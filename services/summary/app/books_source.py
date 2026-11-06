"""Reads a book from the Books DB in the shape booksum.gutenberg.load_gutenberg_book() returns,
so run_txt.summarize_book() can take it without touching a file."""
import re

from pymongo import MongoClient

from . import gutenberg_outline, settings

_db = MongoClient(settings.BOOKS_MONGO_URI)[settings.BOOKS_DB]


class BookNotReady(Exception):
    pass


# Catalog genre → booksum genre (booksum.profiles.GENRE_ALIASES). The catalog knows Dracula is horror; without
# this hint booksum guesses from the text and a love-letter-heavy novel can come out as "fiction (general)".
# "Classic" and "History" (the seed files some novels there) say nothing reliable, so booksum still detects those.
GENRE_HINTS = {"Horror": "horror", "Mystery": "mystery", "Romance": "romance", "Fantasy": "fantasy",
               "Science Fiction": "scifi", "Adventure": "adventure", "Philosophy": "philosophy"}


def genre_hint(doc: dict) -> str:
    return next((GENRE_HINTS[g] for g in doc.get("genres", []) if g in GENRE_HINTS), "")


def get_book_doc(book_id: str) -> dict | None:
    return _db.books.find_one({"_id": book_id})


def load_book(book_id: str) -> dict:
    doc = get_book_doc(book_id)
    if doc is None:
        raise KeyError(book_id)
    text = doc.get("text") or {}
    if text.get("status") != "ready":
        raise BookNotReady(f"text for {book_id} is '{text.get('status', 'pending')}', run data/scripts/03_fetch_texts.py")

    chapters = [
        {"number": c["number"], "title": c["title"], "text": c["text"], "part": c.get("part")}
        for c in _db.book_chapters.find({"bookId": book_id}).sort("number", 1)
    ]
    meta = {
        "book_id": book_id,
        "title": doc["title"],
        "author": ", ".join(a["name"] for a in doc.get("authors", [])),
        "language": doc.get("language", "en"),
        "gutenberg_id": doc.get("source", {}).get("id"),
        "release_date": "",
        "parts": text.get("parts"),
        "source": "gutenberg",
        "source_file": f"pg{doc.get('source', {}).get('id')}.txt",
    }
    report = {"chapter_method": text.get("chapterMethod", "headings"), "chapters": len(chapters),
              "words": sum(c.get("words", 0) for c in _db.book_chapters.find({"bookId": book_id}, {"words": 1}))}
    return {"meta": meta, "chapters": chapters, "text": "\n\n".join(c["text"] for c in chapters), "report": report,
            "genre_hint": genre_hint(doc)}


def story_outline(book_id: str) -> str:
    """What the whole book is about, for blurbs: the Gutenberg outline, else the Open Library description when it
    is prose (for some books that field holds subject headings, which say nothing of the story).
    A book without an outline yet (one added later) gets it from its Gutenberg page here, once."""
    doc = _db.books.find_one({"_id": book_id}, {"storyOutline": 1, "description": 1, "source": 1}) or {}
    if gutenberg_outline.due(doc):
        try:
            doc["storyOutline"] = {"text": gutenberg_outline.fetch_and_store(_db.books, doc)}
        except Exception as e:  # offline or Gutenberg down: the blurb is written from the notes, tried again next time
            print(f"⚠️  No story outline for {book_id} ({type(e).__name__}: {e})", flush=True)
    outline = story_only((doc.get("storyOutline") or {}).get("text") or "")
    if outline:
        return outline
    desc = doc.get("description") or ""
    desc = story_only(desc)
    return desc if len(desc.split()) >= 25 and "." in desc else ""


# Gutenberg outlines open with '"Title" by Author is a novel written in 1897.' and often end on the book's fame.
# Blurbs are about the story, so those sentences are left out (otherwise they come back as praise).
_ABOUT_THE_BOOK = re.compile(r"\b(published|written in|seminal|classic|masterpiece|timeless|enduring|influential|pioneering|literary|dramati[sz]ed|famous|adaptations|versions|wikipedia|"
                             r"literature|illustrat\w*|generations|popular conception|beloved|acclaimed)\b", re.I)


# Words that start telling how the story ends: the rest of that sentence is cut, so a blurb cannot give it away.
_ENDING = re.compile(r"[,;]?\s+(?:before (?:being|finally)|eventually|finally|ultimately|in the end|at last|"
                     r"which ends|ending with|only to)\b.*$", re.I)


def story_only(outline: str) -> str:
    sentences = re.split(r"(?<=[.!?)])\s+(?=[\"“(A-Z])", outline.strip())
    keep = []
    for s in sentences:
        if not s or _ABOUT_THE_BOOK.search(s) or re.match(r"^[\"“].+?[\"”] by ", s):
            continue
        cut = _ENDING.sub("", s).rstrip(" ,;.")
        if len(cut.split()) >= 4:
            keep.append(cut + ".")
    return " ".join(keep)
