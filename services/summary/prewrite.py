"""Background pre-writer: replaces quick summaries with detailed ones written by the local Qwen model.

How summaries reach readers:
  1. The first time someone opens a summary, the service makes a quick one (extractive, ~10 s) and Groq polishes it.
  2. This script later writes the same summary with Qwen (about an hour per book on a 4 GB laptop GPU), Groq polishes
     it, and it replaces the quick one. Everyone opening it after that gets the detailed summary at once.
  3. Blurbs are not written by Qwen: Groq writes them from the book's detailed gist (written first if missing), with
     the prompt in blurb_prompt.txt word for word, so the blurb comes from the whole storyline.

    python prewrite.py --dry-run                      what would be written, in order
    python prewrite.py                                every quick gist/blurb people have opened, oldest first
    python prewrite.py --books gutenberg-11,gutenberg-345 --types gist,blurb    demo books, even if never opened
    python prewrite.py --loop                         keep going: check for new requests every 10 minutes (overnight)
    python prewrite.py --limit 3 --model auto         at most 3; model: auto (best for this GPU) or a Hugging Face id

Run from services/summary with this folder's Python. Stop any time with Ctrl+C: finished summaries are kept.
Chapter-wise and page-by-page summaries are left out by default: with Qwen they take many hours per book.
"""
import argparse
import re
import sys
import time
import traceback
from datetime import datetime, timezone
from types import SimpleNamespace

from pymongo import MongoClient

from app import settings  # loads .env first
from app import refine
import refine_summaries as R
from app.books_source import load_book, story_outline
from booksum.backends import OLLAMA_DEFAULT_MODEL, OLLAMA_HOST
from booksum.database import SQLiteRepository
from run_pdf import make_generator
from run_txt import mongo_document, summarize_book

LOOP_WAIT_S = 600
summaries = MongoClient(settings.SUMMARY_MONGO_URI)[settings.SUMMARY_DB][settings.SUMMARY_COLLECTION]


def queue(book_ids: list[str], types: list[str]) -> list[dict]:
    """What to write next: named books first, then quick summaries people opened, oldest first."""
    keys = [{"book_id": b, "summary_type": t, "spoiler_free_up_to": None} for b in book_ids for t in types]
    for d in summaries.find({"summary_type": {"$in": types}, "detailed": {"$ne": True}},
                            {"book_id": 1, "summary_type": 1, "spoiler_free_up_to": 1}).sort("created_at", 1):
        keys.append({"book_id": d["book_id"], "summary_type": d["summary_type"], "spoiler_free_up_to": d["spoiler_free_up_to"]})
    seen, todo = set(), []
    for k in keys:
        sig = (k["book_id"], k["summary_type"], k["spoiler_free_up_to"])
        if sig in seen or summaries.count_documents({**k, "detailed": True}):
            continue
        seen.add(sig)
        todo.append(k)
    return todo


def write_blurb(key: dict, gen) -> str:
    """Groq writes the blurb from the detailed gist (the whole storyline, already checked against the book)."""
    t0 = time.time()
    gist_key = {"book_id": key["book_id"], "summary_type": "gist", "spoiler_free_up_to": None}
    gist = summaries.find_one({**gist_key, "detailed": True})
    if not gist:
        print(f"   ↳ detailed gist first: {write(gist_key, gen)}", flush=True)
        gist = summaries.find_one({**gist_key, "detailed": True})
        if not gist:
            return "kept the quick blurb (there is no detailed gist to write it from)"
    if not refine.enabled():
        return "kept the quick blurb (Groq is not set up)"
    header, notes = R.split_header(gist.get("refined_summary") or gist["summary"])
    try:
        text, model = refine.blurb_from_gist(summaries, R.blurb_notes(story_outline(key["book_id"]), notes))
    except Exception as e:
        return f"kept the quick blurb ({type(e).__name__}: {e})"
    now = datetime.now(timezone.utc)
    old = summaries.find_one(key) or {}
    head = R.split_header(old.get("summary", ""))[0] or re.sub(r"gist of the book", "blurb", header)
    skip = {"_id", "summary", "refined_summary", "refined_at", "refined_model", "refine_failed_at", "refine_error",
            "sections", "stats", "prewritten_at", "summary_type", "spoiler_free_up_to", "created_at"}
    doc = {k: v for k, v in gist.items() if k not in skip}
    doc.update(key, summary=head.rstrip() + "\n\n## Blurb\n\n" + text + "\n",
               sections=[{"heading": "Blurb", "paragraphs": [text], "mode": "groq-from-gist"}],
               created_at=old.get("created_at", now), detailed=True, prewritten_at=now,
               blurb_source="detailed gist", refined_model=model, refined_at=now)
    summaries.replace_one(key, doc, upsert=True)
    return f"detailed blurb by Groq from the gist, {len(text.split())} words, {time.time() - t0:.0f}s"


def write(key: dict, gen) -> str:
    if key["summary_type"] == "blurb":
        return write_blurb(key, gen)
    t0 = time.time()
    book = load_book(key["book_id"])
    args = SimpleNamespace(title=None, author="", genre=book.pop("genre_hint", ""), intent="default",
                           up_to=key["spoiler_free_up_to"], page_words=None, thorough=False, debug=False)
    res = summarize_book(None, key["summary_type"], args, gen, SQLiteRepository(":memory:"), book)
    written = sum(s.get("mode") in ("llm", "llm-staged") for s in res["out"]["sections"])
    if not written:  # the model wrote nothing it could stand behind: keep the quick summary
        return f"kept the quick summary (the model's text did not pass its checks), {time.time() - t0:.0f}s"
    doc = mongo_document(res, key["summary_type"], gen)
    doc.update(detailed=True, prewritten_at=datetime.now(timezone.utc))
    summaries.replace_one(key, doc, upsert=True)
    polished = ""
    saved = summaries.find_one(key)
    if refine.wanted(saved):
        polished = ", polished" if refine.polish(summaries, saved).get("refined_summary") else ", not polished"
    return f"detailed ({written}/{len(res['out']['sections'])} sections by the model){polished}, {time.time() - t0:.0f}s"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--books", default="", help="Comma-separated book ids to write first")
    ap.add_argument("--types", default="gist,blurb", help="Summary types (default gist,blurb)")
    ap.add_argument("--limit", type=int, default=0, help="Stop after this many (0 = no limit)")
    ap.add_argument("--model", default="auto", help="auto, or a Hugging Face model id")
    ap.add_argument("--loop", action="store_true", help="When done, check for new requests every 10 minutes")
    ap.add_argument("--dry-run", action="store_true", help="Only list what would be written")
    args = ap.parse_args()
    book_ids = [b.strip() for b in args.books.split(",") if b.strip()]
    types = [t.strip() for t in args.types.split(",") if t.strip()]

    gen, done = None, 0
    while True:
        todo = queue(book_ids, types)
        if args.dry_run:
            for k in todo:
                print(f"  {k['book_id']} [{k['summary_type']}{', up to ch ' + str(k['spoiler_free_up_to']) if k['spoiler_free_up_to'] else ''}]")
            print(f"{len(todo)} to write")
            return 0
        for k in todo:
            if args.limit and done >= args.limit:
                return 0
            if gen is None:  # load once, only when there is work
                gen = make_generator(SimpleNamespace(engine="auto", model=args.model, ollama_model=OLLAMA_DEFAULT_MODEL,
                                                     ollama_host=OLLAMA_HOST, ctx=8192, four_bit=False))
            if summaries.count_documents({**k, "detailed": True}):
                continue  # written meanwhile (a blurb writes its gist first)
            print(f"✍️  {k['book_id']} [{k['summary_type']}]", flush=True)
            try:
                print(f"   → {write(k, gen)}", flush=True)
            except Exception:
                traceback.print_exc()
            done += 1
        if not args.loop:
            print(f"Done: {done} written")
            return 0
        book_ids = []  # named books are done; from now on only new requests
        time.sleep(LOOP_WAIT_S)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\nStopped. Finished summaries are kept.")
