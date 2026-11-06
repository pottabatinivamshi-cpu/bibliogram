"""Adds Project Gutenberg books to Bibliogram in one command: everything the app needs, start to finish.

    services/summary/.venv/Scripts/python data/scripts/add_books.py 1342 84 2701
    services/summary/.venv/Scripts/python data/scripts/add_books.py https://www.gutenberg.org/ebooks/1342
    services/summary/.venv/Scripts/python data/scripts/add_books.py 1342 --genre Romance     set the shelf yourself
    services/summary/.venv/Scripts/python data/scripts/add_books.py 1342 --dry-run           only check the books

For each Gutenberg book number (or ebook link) it:
  1. reads the book's details from Gutenberg (title, author, language, subjects, bookshelves)
  2. refuses it if it is not an English text, is already in the catalog, or fails the content rules used for the
     catalog (05_select_new_books.py: nothing sexual or suggestive, no slurs, no magazines/plays/poetry/volumes)
  3. puts it on a genre shelf (Gutenberg subjects; --genre overrides)
  4. imports it (01), finds its Open Library cover and ISBNs (02), Gutenberg's own cover if there is none (02)
  5. downloads and cleans the text into chapters (03)
  6. removes it again if it has no contents list or chapters, like the rest of the catalog (06's rule)
  7. stores its story outline for blurbs (the summary service would also fetch it by itself)
  8. tells the recommender to reload the catalog, if it is running
Added books are recorded in data/seed/bibliogram_books_added.json, so a full re-import brings them back.
Summaries need nothing: they are written the first time someone opens them.
"""
import argparse
import importlib.util
import json
import os
import re
import subprocess
import sys
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SEEDS = ROOT / "data" / "seed"
ADDED = SEEDS / "bibliogram_books_added.json"
PENDING = SEEDS / "_pending_import.json"   # only this run's books, for 01_import_books.js; removed afterwards
sys.path.insert(0, str(ROOT / "services" / "summary"))

from dotenv import load_dotenv  # noqa: E402
from pymongo import MongoClient  # noqa: E402

from app import gutenberg_outline  # noqa: E402

load_dotenv(HERE / ".env")
USER_AGENT = "Bibliogram/0.1 (book reader student project)"
GENRES = ["Mystery", "Adventure", "Science Fiction", "Romance", "History", "Fantasy", "Horror", "Philosophy", "Classic"]
NS = {"rdf": "http://www.w3.org/1999/02/22-rdf-syntax-ns#", "dcterms": "http://purl.org/dc/terms/",
      "pgterms": "http://www.gutenberg.org/2009/pgterms/", "dcam": "http://purl.org/dc/dcam/"}


def load_rules():
    """The catalog's content rules and genre mapping, from 05_select_new_books.py (one place for them)."""
    spec = importlib.util.spec_from_file_location("select_rules", HERE / "05_select_new_books.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def book_number(arg: str) -> str:
    m = re.search(r"(\d+)\D*$", arg.strip())
    if not m:
        raise SystemExit(f"Not a Gutenberg book number or link: {arg}")
    return m.group(1)


def gutenberg_record(number: str) -> dict:
    """Title, authors, language, type, issued date, LCSH subjects and bookshelves from the book's RDF record."""
    url = f"https://www.gutenberg.org/ebooks/{number}.rdf"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as res:
        root = ET.fromstring(res.read())
    ebook = root.find("pgterms:ebook", NS)
    if ebook is None:
        raise ValueError("Gutenberg has no record for this number")

    def text(path):
        el = ebook.find(path, NS)
        return (el.text or "").strip() if el is not None else ""

    subjects, kind = [], ""
    for subj in ebook.findall("dcterms:subject", NS):
        value = subj.find(".//rdf:value", NS)
        member = subj.find(".//dcam:memberOf", NS)
        scheme = member.get(f"{{{NS['rdf']}}}resource", "") if member is not None else ""
        if value is not None and scheme.endswith("LCSH"):
            subjects.append(value.text.strip())
    type_el = ebook.find("dcterms:type//rdf:value", NS)
    kind = (type_el.text or "").strip() if type_el is not None else ""
    return {
        "number": number,
        "title": re.sub(r"\s+", " ", text("dcterms:title")),
        "authors": [(a.text or "").strip() for a in ebook.findall("dcterms:creator//pgterms:name", NS)],
        "language": text("dcterms:language//rdf:value"),
        "type": kind,
        "issued": text("dcterms:issued"),
        "subjects": "; ".join(subjects),
        "shelves": "; ".join((v.text or "").strip() for v in ebook.findall("pgterms:bookshelf//rdf:value", NS)),
    }


def check(rec: dict, rules, have: set[str], genre: str | None) -> tuple[dict | None, str]:
    """(seed entry, "") for a book that may be added, or (None, the reason it is not)."""
    if rec["number"] in have:
        return None, "already in the catalog"
    if rec["type"] and rec["type"] != "Text":
        return None, f"not a text ({rec['type']})"
    if rec["language"] != "en":
        return None, f"not English ({rec['language'] or 'unknown language'})"
    everything = f"{rec['title']} {rec['subjects']} {rec['shelves']}"
    if rec["number"] in rules.EXCLUDE or rules.BLOCK.search(everything):
        return None, "left out by the content rules (sexual or suggestive themes)"
    if rules.SLURS.search(everything):
        return None, "left out by the content rules (a slur in its title or subjects)"
    if rules.NOT_A_BOOK.search(rec["title"]) or re.search(r"periodical|poetry|drama", rec["shelves"], re.I):
        return None, "not a single readable book (magazine, volume, plays, poetry, reference...)"
    authors = [a for a in (rules.clean_author(x) for x in rec["authors"]) if a]
    if not authors:
        return None, "no author on record"
    shelf = genre or rules.GENRE_FIX.get(rec["number"]) or rules.genre_of(rec["subjects"], rec["shelves"])
    return {
        "title": rules.clean_title(rec["title"]),
        "authors": authors,
        "description": ", ".join(s.strip() for s in rec["subjects"].split(";") if s.strip()),
        "genres": [shelf],
        "language": "en",
        "publicationYear": None,
        "coverUrl": None,
        "source": "Project Gutenberg",
        "sourceId": rec["number"],
        "sourceUrl": f"https://www.gutenberg.org/ebooks/{rec['number']}",
        "textUrl": f"https://www.gutenberg.org/ebooks/{rec['number']}.txt.utf-8",
        "textFormat": "text/plain",
        "released": rec["issued"],
    }, ""


def run(step: str, cmd: list[str]) -> None:
    print(f"\n── {step}", flush=True)
    res = subprocess.run(cmd, cwd=HERE, env={**os.environ, "PYTHONIOENCODING": "utf-8"})
    if res.returncode != 0:
        raise SystemExit(f"{step} failed (exit {res.returncode}). Fix the problem and run the same command again: "
                         "books already added are kept and skipped.")


def remove_books(client, ids: list[str]) -> None:
    """Takes books back out (no chapters): catalog, chapters and the added-books record. Nothing else points to a
    book that was added a minute ago."""
    books = client[os.getenv("BOOKS_DB", "bibliogram_books")]
    books.books.delete_many({"_id": {"$in": ids}})
    books.book_chapters.delete_many({"bookId": {"$in": ids}})
    numbers = {i.removeprefix("gutenberg-") for i in ids}
    if ADDED.exists():
        kept = [b for b in json.loads(ADDED.read_text(encoding="utf-8")) if b["sourceId"] not in numbers]
        ADDED.write_text(json.dumps(kept, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def reload_recommender() -> str:
    url = os.getenv("RECOMMENDATION_URL", "http://localhost:8002").rstrip("/") + "/reload"
    try:
        urllib.request.urlopen(urllib.request.Request(url, data=b"", method="POST"), timeout=120).read()
        return "reloaded"
    except Exception as e:
        return f"not reachable ({type(e).__name__}); it picks the new books up when it next starts"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("books", nargs="+", help="Gutenberg book numbers or ebook links")
    ap.add_argument("--genre", choices=GENRES, help="Shelf for all books in this run (default: from their subjects)")
    ap.add_argument("--dry-run", action="store_true", help="Only check the books; change nothing")
    args = ap.parse_args()

    client = MongoClient(os.getenv("BOOKS_MONGO_URI", "mongodb://127.0.0.1:27017"))
    db = client[os.getenv("BOOKS_DB", "bibliogram_books")]
    have = {b["source"]["id"] for b in db.books.find({}, {"source.id": 1}) if b.get("source", {}).get("id")}
    rules = load_rules()

    print("── Checking the books on Gutenberg")
    entries = []
    for number in dict.fromkeys(book_number(a) for a in args.books):
        try:
            rec = gutenberg_record(number)
        except Exception as e:
            print(f"  ✗ #{number}: could not read its Gutenberg record ({e})")
            continue
        entry, why = check(rec, rules, have, args.genre)
        if entry:
            entries.append(entry)
            print(f"  ✓ #{number} {entry['title']} — {', '.join(entry['authors'])} → {entry['genres'][0]}")
        else:
            print(f"  ✗ #{number} {rec['title'] or ''}: {why}")
    if not entries:
        print("\nNothing to add.")
        return 1
    if args.dry_run:
        print(f"\nDry run: {len(entries)} book(s) would be added. Nothing was changed.")
        return 0

    added = json.loads(ADDED.read_text(encoding="utf-8")) if ADDED.exists() else []
    added += [e for e in entries if e["sourceId"] not in {a["sourceId"] for a in added}]
    ADDED.write_text(json.dumps(added, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    PENDING.write_text(json.dumps(entries, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    try:
        run("1/5 Importing into the catalog", ["node", "01_import_books.js", str(PENDING)])
    finally:
        PENDING.unlink(missing_ok=True)
    run("2/5 Covers and ISBNs from Open Library", ["node", "02_enrich_openlibrary.js"])
    run("    Gutenberg covers where Open Library has none", ["node", "02_enrich_openlibrary.js", "--gutenberg-covers"])
    run("3/5 Downloading and cleaning the texts", [sys.executable, "03_fetch_texts.py"])

    print("\n── 4/5 Checking chapters and story outlines", flush=True)
    ids = [f"gutenberg-{e['sourceId']}" for e in entries]
    ready, dropped = [], []
    for doc in db.books.find({"_id": {"$in": ids}}, {"title": 1, "text": 1, "source": 1, "storyOutline": 1}):
        text = doc.get("text") or {}
        if text.get("status") != "ready":
            dropped.append((doc, "its text could not be downloaded"))
        elif text.get("chapterMethod") == "sections":
            dropped.append((doc, "no contents list or chapters"))
        else:
            ready.append(doc)
    if dropped:
        remove_books(client, [d["_id"] for d, _ in dropped])
    for doc in ready:
        if gutenberg_outline.due(doc):
            try:
                found = gutenberg_outline.fetch_and_store(db.books, doc)
                print(f"  {doc['title']}: {'story outline stored' if found else 'no story outline on Gutenberg'}")
            except Exception as e:  # the summary service fetches it later
                print(f"  {doc['title']}: story outline not fetched now ({type(e).__name__}: {e}); "
                      "the summary service will fetch it")

    print("\n── 5/5 Recommender: " + reload_recommender())
    print("\n════ Result")
    for doc in ready:
        t = doc["text"]
        print(f"  ✓ {doc['title']}: {t.get('chapterCount')} chapters, {t.get('wordCount', 0):,} words")
    for doc, why in dropped:
        print(f"  ✗ {doc['title']}: removed again ({why})")
    print(f"\n{len(ready)} book(s) added. Catalog: {db.books.count_documents({})} books. They are on their shelves now; "
          "summaries are written when first opened.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
