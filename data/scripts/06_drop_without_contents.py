"""Removes books that have no chapter structure: no table of contents and no chapter headings, so
03_fetch_texts.py could only cut them into ~3,000-word "sections" (short stories, sketches, collections).
The catalog keeps books that read like the original library: a contents list or real chapters.

Run after 03_fetch_texts.py, with the summary service's Python:
    services/summary/.venv/Scripts/python data/scripts/06_drop_without_contents.py           list them
    services/summary/.venv/Scripts/python data/scripts/06_drop_without_contents.py --delete  remove them

--delete removes each book from the Books DB (catalog + chapters), its saved summaries, the translation
service's copy, likes / reading progress / posts that point to it, and its entry in the seed files, so a
re-import does not bring it back.
"""
import argparse
import json
import os
from pathlib import Path

from dotenv import load_dotenv
from pymongo import MongoClient

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(Path(__file__).with_name(".env"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--delete", action="store_true")
    args = ap.parse_args()

    client = MongoClient(os.getenv("BOOKS_MONGO_URI", "mongodb://127.0.0.1:27017"))
    books = client[os.getenv("BOOKS_DB", "bibliogram_books")]
    drop = list(books.books.find({"text.chapterMethod": "sections"}, {"title": 1, "source.id": 1, "text.chapterCount": 1}))
    for b in drop:
        print(f"{b['_id']:<18} {b['text']['chapterCount']:>3} part(s) | {b['title']}")
    print(f"\n{len(drop)} book(s) without chapters")
    if not args.delete or not drop:
        return

    ids = [b["_id"] for b in drop]
    print("books", books.books.delete_many({"_id": {"$in": ids}}).deleted_count)
    print("chapters", books.book_chapters.delete_many({"bookId": {"$in": ids}}).deleted_count)
    print("summaries", client["bibliogram_summaries"].summaries.delete_many({"book_id": {"$in": ids}}).deleted_count)
    print("translation copies", client["bibliogram"].books.delete_many({"catalogId": {"$in": ids}}).deleted_count)
    users = client[os.getenv("USERS_DB", "bibliogram_users")]
    print("likes/progress/activity/posts",
          [users[c].delete_many({"bookId": {"$in": ids}}).deleted_count for c in ("likes", "progress", "activity", "posts")])

    source_ids = {b["source"]["id"] for b in drop}
    for seed in (ROOT / "data" / "seed").glob("bibliogram_books*.json"):
        raw = seed.read_text(encoding="utf-8")
        data = json.loads(raw)
        kept = [b for b in data if b["sourceId"] not in source_ids]
        if len(kept) != len(data):
            seed.write_text(json.dumps(kept, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            print(f"{seed.name}: {len(data)} -> {len(kept)}")
    print("catalog now", books.books.count_documents({}))


if __name__ == "__main__":
    main()
