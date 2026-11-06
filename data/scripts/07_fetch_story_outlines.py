"""Optional: stores every book's story outline from its Project Gutenberg page at once (books.storyOutline).

You do not need to run this: the summary service fetches a book's outline by itself the first time a blurb needs it
(services/summary/app/gutenberg_outline.py). Running it ahead of time just saves that second on the first blurb.

Run with the summary service's Python:
    services/summary/.venv/Scripts/python data/scripts/07_fetch_story_outlines.py           books without one
    services/summary/.venv/Scripts/python data/scripts/07_fetch_story_outlines.py --force   every book again
    services/summary/.venv/Scripts/python data/scripts/07_fetch_story_outlines.py --only gutenberg-345
"""
import argparse
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "services" / "summary"))

from dotenv import load_dotenv  # noqa: E402
from pymongo import MongoClient  # noqa: E402

from app import gutenberg_outline  # noqa: E402

load_dotenv(Path(__file__).with_name(".env"))
WAIT_S = 1.5  # be polite to gutenberg.org


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--force", action="store_true", help="Fetch again even if a book has one")
    ap.add_argument("--only", default="", help="Comma-separated book ids")
    args = ap.parse_args()

    db = MongoClient(os.getenv("BOOKS_MONGO_URI", "mongodb://127.0.0.1:27017"))[os.getenv("BOOKS_DB", "bibliogram_books")]
    query = {"source.name": "Project Gutenberg"}
    if args.only:
        query["_id"] = {"$in": [b.strip() for b in args.only.split(",") if b.strip()]}
    books = [b for b in db.books.find(query, {"title": 1, "source": 1, "storyOutline": 1})
             if args.force or args.only or gutenberg_outline.due(b)]
    print(f"{len(books)} book(s) to check")
    found = 0
    for i, b in enumerate(books, start=1):
        try:
            text = gutenberg_outline.fetch_and_store(db.books, b)
        except Exception as e:  # network trouble: tried again on the next run (or by the summary service)
            print(f"{i}/{len(books)} {b['title']}: failed ({e})")
            continue
        found += bool(text)
        print(f"{i}/{len(books)} {b['title']}: {'outline, ' + str(len(text.split())) + ' words' if text else 'none'}")
        time.sleep(WAIT_S)
    print(f"Done: {found} outline(s) stored")


if __name__ == "__main__":
    sys.exit(main())
