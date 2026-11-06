"""Picks recent Project Gutenberg releases for the catalog and writes them in the seed format.

    python data/scripts/05_select_new_books.py <pg_catalog.csv.gz> [--since 2024-01-01] [--out data/seed/bibliogram_books_new.json]

pg_catalog.csv(.gz) is Gutenberg's own catalog: https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv.gz
Then import as usual:  node 01_import_books.js ../seed/bibliogram_books_new.json  → 02 → 03.

What is kept: English texts released on or after --since, not already in the seed files, that read as stories
(fiction, story collections, or philosophy), sorted into the app's nine genres with a quota for each.
What is left out:
  - anything sexual or suggestive, by title, subject or bookshelf (BLOCK below)
  - titles with ethnic slurs, which some old books carry
  - magazines, single volumes/parts, collected works, indexes, plays, poetry, manuals, reports
At most 2 books per author; authors with many Gutenberg books come first (a rough "well known" signal).
The output is a candidate list: read it before importing.
"""
import argparse
import csv
import gzip
import io
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SEEDS = ROOT / "data" / "seed"

# sexual / suggestive themes: matched in title, subjects and bookshelves
BLOCK = re.compile(
    r"\b(erotic\w*|sex|sexual\w*|sexes|porn\w*|obscen\w*|prostitut\w*|courtesan\w*|harem\w*|libertin\w*|lust\w*|"
    r"seduc\w*|flagell\w*|nud(e|ity|ist)\w*|brothel\w*|venereal|adulter\w*|mistress\w*|homosexual\w*|lesbian\w*|"
    r"incest\w*|fetish\w*|kama|sensual\w*|voluptu\w*|bawdy|ribald\w*|risqu\w*|naughty|wanton\w*|concubin\w*|"
    r"debauch\w*|scandal\w*|marriage customs|man-woman relationships|birth control|eugenics|"
    # old words that read differently today (The Gay Adventure was removed from the catalog for this)
    r"gay|gaiety|queer)\b",
    re.I,
)
# slurs that appear in some old titles and subjects
SLURS = re.compile(r"\b(nigger\w*|darke?y\w*|coon\w*|squaw\w*|injun\w*|chink\w*|jap|japs|savages?)\b", re.I)
# not a single readable book
NOT_A_BOOK = re.compile(
    r"\b(vol\.?|volume|no\.\s*\d|number \d|part \d|magazine|journal|weekly|almanac|annual|index|catalogue|catalog|"
    r"complete works|collected works|works of|letters of|report|proceedings|transactions|bulletin|manual|"
    r"handbook|cookery|cook book|grammar|dictionary|sermons?|hymns?|poems|poetry|verses|ballads|plays?|drama)\b",
    re.I,
)
STORY = re.compile(r"\b(fiction|stories|tales|novel|fables|legends)\b", re.I)

# subject words → genre, first match wins (order matters: "ghost stories" is Horror before generic fiction)
GENRES = [
    ("Horror", r"horror|ghost|supernatural|vampire|haunted|occult|weird"),
    ("Science Fiction", r"science fiction|space flight|interplanetary|robots|time travel|future|outer space|life on other planets"),
    ("Fantasy", r"fantasy|fairy|magic|dragons|imaginary|enchant|wizards"),
    ("Mystery", r"detective|mystery|mysteries|crime|murder|private investigators|police|criminal investigation"),
    ("Adventure", r"adventure|sea stories|western stories|pirates|explorers|survival|shipwreck|frontier|treasure|cowboys|war stories"),
    ("Romance", r"love stories|romance|courtship"),
    ("History", r"historical fiction|history|kings and rulers|middle ages|war,|wars"),
    ("Philosophy", r"philosophy|ethics|metaphysics|stoic"),
]
# Hand review of the picks (2026-11, catalog of 2026-11-01): left out despite passing the filters …
EXCLUDE = {
    "73496": "An eye for the ladies: suggestive title",
    "73523": "The girl from Bodies, Inc.: suggestive title",
    "78270": "Another study of woman: suggestive subject matter",
    "76031": "Beyond the pleasure principle: double meaning",
    "74484": "The Octoroon: racial term in the title",
    "72715": "Harry Muir: one volume of several",
    "72777": "Harry Muir: one volume of several",
    "73636": "New Nick Carter weekly, No. 11: a magazine issue",
    "73086": "Harry Muir: one volume of several",
    "72966": "The horror at Red Hook: openly racist",
    "79473": "King Time: verse, not a story",
    "73691": "D. H. Lawrence essays: often sexual themes, and not a story",
    "73638": "The disciple: built around a seduction",
}
# … and genres the subject keywords got wrong
GENRE_FIX = {
    "75435": "Classic",          # Wodehouse, Fish preferred: comedy
    "73065": "Adventure",        # Too much progress for Piperock: western
    "72938": "Adventure",        # Tarzan, lord of the jungle
    "72578": "Science Fiction",  # Tom Swift and his talking pictures
    "72659": "Science Fiction",  # Tom Swift and his chest of secrets
    "73611": "Science Fiction",  # The life-masters
    "79764": "Science Fiction",  # Dead end
    "79851": "Science Fiction",  # Faith killer
    "74975": "Adventure",        # The boys of the "Puffin": sea scouts
    "74662": "Classic",          # The mirror and the bracelet: children's moral story
}

QUOTA = {"Mystery": 12, "Adventure": 12, "Science Fiction": 10, "Romance": 9, "History": 10,
         "Fantasy": 8, "Horror": 8, "Philosophy": 5, "Classic": 10}


def clean_title(title: str) -> str:
    """Gutenberg's catalog marks a subtitle with "$b": "Peter Pan : $b [Peter and Wendy]" -> "Peter Pan [Peter and Wendy]"."""
    title = re.sub(r"\s*:?\s*\$b\s*(?=\[)", " ", title)
    title = re.sub(r"\s*:?\s*\$b\s*", ": ", title)
    title = re.sub(r"\s*\$[a-z]\s*", " ", title)
    return re.sub(r"\s+", " ", title).strip()


def clean_author(raw: str) -> str | None:
    """"Doyle, Arthur Conan, 1859-1930 [Illustrator]" → "Doyle, Arthur Conan"; roles other than author are dropped."""
    if re.search(r"\[(illustrator|translator|editor|contributor|commentator|annotator|compiler)\]", raw, re.I):
        return None
    name = re.sub(r"\[[^\]]*\]", "", raw)
    name = re.sub(r",?\s*(\d{3,4}\??|-)\s*-?\s*(\d{3,4}\??)?\s*(BCE|CE|AD|BC)?\s*$", "", name).strip(" ,")
    return name or None


def genre_of(subjects: str, shelves: str) -> str:
    text = f"{subjects} {shelves}".lower()
    for genre, pattern in GENRES:
        if re.search(pattern, text):
            return genre
    return "Classic"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("catalog")
    ap.add_argument("--since", default="2024-01-01")
    ap.add_argument("--out", default=str(SEEDS / "bibliogram_books_new.json"))
    args = ap.parse_args()

    opener = gzip.open if args.catalog.endswith(".gz") else open
    with opener(args.catalog, "rt", encoding="utf-8") as f:
        rows = list(csv.DictReader(io.StringIO(f.read())))

    have = {b["sourceId"] for p in SEEDS.glob("bibliogram_books*.json") if p.resolve() != Path(args.out).resolve()
            for b in json.loads(p.read_text(encoding="utf-8"))}
    works_by_author = Counter(clean_author(a) for r in rows for a in r["Authors"].split("; ") if clean_author(a))

    candidates = []
    for r in rows:
        if r["Type"] != "Text" or r["Language"] != "en" or r["Issued"] < args.since or r["Text#"] in have:
            continue
        if r["Text#"] in EXCLUDE:
            continue
        title, subjects, shelves = r["Title"].strip(), r["Subjects"], r["Bookshelves"]
        everything = f"{title} {subjects} {shelves}"
        if BLOCK.search(everything) or SLURS.search(everything):
            continue
        if NOT_A_BOOK.search(title) or re.search(r"periodical|poetry|drama", shelves, re.I):
            continue
        genre = GENRE_FIX.get(r["Text#"]) or genre_of(subjects, shelves)
        if not (STORY.search(subjects) or genre == "Philosophy"):
            continue
        authors = [a for a in (clean_author(x) for x in r["Authors"].split("; ")) if a]
        if not authors or authors[0].lower().startswith(("anonymous", "various", "unknown")):
            continue
        candidates.append({"row": r, "title": title, "authors": authors, "genre": genre,
                           "fame": works_by_author[authors[0]]})

    candidates.sort(key=lambda c: (-c["fame"], c["row"]["Issued"]), reverse=False)
    picked, per_genre, per_author = [], defaultdict(int), defaultdict(int)
    for c in candidates:
        g, a = c["genre"], c["authors"][0]
        if per_genre[g] >= QUOTA[g] or per_author[a] >= 2:
            continue
        per_genre[g] += 1
        per_author[a] += 1
        r = c["row"]
        picked.append({
            "title": clean_title(c["title"]),
            "authors": c["authors"],
            "description": ", ".join(s.strip() for s in r["Subjects"].split(";") if s.strip()),
            "genres": [g],
            "language": "en",
            "publicationYear": None,
            "coverUrl": None,
            "source": "Project Gutenberg",
            "sourceId": r["Text#"],
            "sourceUrl": f"https://www.gutenberg.org/ebooks/{r['Text#']}",
            "textUrl": f"https://www.gutenberg.org/ebooks/{r['Text#']}.txt.utf-8",
            "textFormat": "text/plain",
            "released": r["Issued"],
        })

    Path(args.out).write_text(json.dumps(picked, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(candidates)} candidates -> {len(picked)} picked -> {args.out}")
    print(dict(per_genre))


if __name__ == "__main__":
    main()
