"""Downloads each book's text from Project Gutenberg, cleans it with the summary model's Gutenberg cleaner
(services/summary/booksum/gutenberg.py) and stores the chapters in the Books DB:

    book_chapters   {bookId, number, title, part, text, words}
    books.text      {status: ready|failed, chapterMethod, chapterCount, wordCount, parts, fetchedAt}

Every service then reads the same cleaned chapters.

Run with the summary service's Python (it has pymongo and booksum):
    services/summary/.venv/Scripts/python data/scripts/03_fetch_texts.py            books not downloaded yet
    services/summary/.venv/Scripts/python data/scripts/03_fetch_texts.py --force    every book again
    services/summary/.venv/Scripts/python data/scripts/03_fetch_texts.py --only gutenberg-1342
"""
import argparse
import os
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "services" / "summary"))

from dotenv import load_dotenv  # noqa: E402
from pymongo import MongoClient  # noqa: E402

from booksum.gutenberg import load_gutenberg_text  # noqa: E402

load_dotenv(Path(__file__).with_name(".env"))
USER_AGENT = "Bibliogram/0.1 (book reader student project)"


def download(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as res:
        return res.read().decode("utf-8-sig", errors="replace")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--only", help="one bookId")
    args = ap.parse_args()

    db = MongoClient(os.getenv("BOOKS_MONGO_URI", "mongodb://127.0.0.1:27017"))[os.getenv("BOOKS_DB", "bibliogram_books")]
    query = {} if args.force else {"text.status": {"$ne": "ready"}}
    if args.only:
        query = {"_id": args.only}
    books = list(db.books.find(query, {"title": 1, "source": 1}))
    print(f"{len(books)} book(s) to download")

    done = failed = 0
    for n, book in enumerate(books, start=1):
        label = f"[{n}/{len(books)}] {book['title']}"
        try:
            raw = download(book["source"]["textUrl"])
            parsed = load_gutenberg_text(raw, f"pg{book['source']['id']}.txt")
            chapters, report = parsed["chapters"], parsed["report"]
            if report["words"] < 100:
                raise ValueError(f"only {report['words']} words after cleaning")

            db.book_chapters.delete_many({"bookId": book["_id"]})
            db.book_chapters.insert_many([{
                "bookId": book["_id"], "number": c["number"], "title": c["title"], "part": c.get("part"),
                "text": c["text"], "words": len(c["text"].split()),
            } for c in chapters])
            db.books.update_one({"_id": book["_id"]}, {"$set": {"text": {
                "status": "ready", "chapterMethod": report["chapter_method"], "chapterCount": len(chapters),
                "wordCount": report["words"], "parts": parsed["meta"].get("parts"),
                "fetchedAt": datetime.now(timezone.utc),
            }}})
            done += 1
            print(f"{label}: {len(chapters)} chapters ({report['chapter_method']}), {report['words']:,} words")
        except Exception as e:
            failed += 1
            db.books.update_one({"_id": book["_id"]}, {"$set": {"text.status": "failed",
                                                                 "text.error": f"{type(e).__name__}: {e}"}})
            print(f"{label}: failed ({type(e).__name__}: {e})")
        time.sleep(2)   # be gentle with gutenberg.org

    print(f"\nDone {done}, failed {failed}. Ready: {db.books.count_documents({'text.status': 'ready'})}"
          f"/{db.books.count_documents({})}")


if __name__ == "__main__":
    main()
