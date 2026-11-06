"""
Summarize Project Gutenberg plain-text books (.txt) with the booksum pipeline and store the results in MongoDB.

Input is one .txt file or a folder of them. For a folder every book is summarised one after another; books already
saved in MongoDB for the same summary type and spoiler limit are skipped (pass --force to redo them), and a final
report lists what was done, skipped and failed.

Summary types are the same as run_pdf.py:

    gist     Overview + plot/argument + main characters/key ideas + what it is about / takeaways
    page     one paragraph per ~800 words of text ("Part N, pages a-b", pages are the internal ~400-word chunks)
    chapter  one or more paragraphs per chapter (chapters come from the book's own table of contents)
    blurb    back-cover blurb, spoiler-free

Pipeline: .txt -> booksum.gutenberg (strip PG header/license, metadata, illustrations/footnotes, CONTENTS, unwrap
hard-wrapped lines, TOC-based chapters) -> genre detection -> sentence selection -> Qwen3 paragraph writing ->
sentence-level verification against the book.

Examples (run from the project root):
    python run_txt.py "data/gutenberg/pg11.txt" --type gist
    python run_txt.py "data/gutenberg/pg11.txt" --type chapter --up-to 3 --out summaries/alice_ch1-3.md
    python run_txt.py "data/gutenberg" --type gist                     # the whole folder
    python run_txt.py "data/gutenberg" --type chapter --model none --no-mongo

If --type is left out you get a menu.
"""

from __future__ import annotations

import argparse
import os
import sys
import time
import traceback

from collections import defaultdict
from datetime import datetime, timezone
from importlib import import_module
from pathlib import Path

from booksum.backends import OLLAMA_DEFAULT_MODEL, OLLAMA_HOST, HashingEmbedder
from booksum.config import PipelineConfig
from booksum.database import SQLiteRepository
from booksum.gutenberg import load_gutenberg_book
from booksum.pipeline import LEVEL_TASKS, BookSummarizationPipeline
from booksum.profiles import GENRE_LABELS, GENRE_SALIENCE
from run_pdf import (SUMMARY_TYPES, choose_type_interactively, load_dotenv, log, log_genre, make_generator,
                     make_request, mongo_safe, nice_chapter_title, summarize_blurb, summarize_gist, to_markdown,
                     to_terminal)


# =========================================================
# SUMMARY TYPES WITHOUT PDF PAGES
# =========================================================

def summarize_txt_pages(pipeline, book_id: str, genre: str, intent: str, up_to: int | None) -> dict:
    """Plain text has no printed pages, so the internal ~400-word pages are summarised in pairs (one section of the
    pyramid each) and labelled "Part N, pages a-b"."""
    ctx = pipeline.context(make_request(book_id, up_to, intent, genre))
    log_genre(ctx)
    per = max(1, pipeline.cfg.pages_per_section)
    groups: dict[tuple[int, int], list[dict]] = defaultdict(list)
    titles, starts = {}, {}
    for ch in sorted(ctx.rows):
        info = pipeline.repo.get_chapter(book_id, ch)
        titles[ch], starts[ch] = nice_chapter_title(info.get("title"), ch), info["start_page"]
        for r in ctx.rows[ch]:
            groups[(ch, (r["page_number"] - starts[ch]) // per)].append(r)

    sections, keys = [], sorted(groups)
    for n, key in enumerate(keys, start=1):
        ch, rows = key[0], groups[key]
        pages = sorted({r["page_number"] for r in rows})
        span = f"page {pages[0]}" if pages[0] == pages[-1] else f"pages {pages[0]}-{pages[-1]}"
        label = f"Part {n}, {span}"
        words = sum(len(r["text"].split()) for r in rows)
        if words < 8:
            log(f"⏭️  {label}: only {words} words, skipped")
            continue
        log(f"📄 {label}/{len(keys)} · {titles[ch]}")
        claims = pipeline.passage_claims(ctx, rows, ch)
        tw, npar = pipeline.target_words("page", words)
        wr = pipeline.write_claims(claims, ctx, LEVEL_TASKS["page"], label, tw, npar)
        sections.append({"heading": f"{label} — {titles[ch]}", "part": n, "pages": [pages[0], pages[-1]],
                         "chapter": ch, "chapter_title": titles[ch], "paragraphs": wr.paragraphs, "mode": wr.mode})
    log(f"✅ Summarised {len(sections)} part(s)")
    return {"genre": ctx.genre, "family": ctx.family, "title": ctx.title, "sections": sections,
            "genre_info": ctx.genre_info, "stats": {"internal_pages": max((s["pages"][1] for s in sections), default=0),
                                                    "parts_summarised": len(sections)}}


def summarize_txt_chapters(pipeline, book_id: str, genre: str, intent: str, up_to: int | None) -> dict:
    ctx = pipeline.context(make_request(book_id, up_to, intent, genre))
    log_genre(ctx)
    chapters = sorted(ctx.rows)
    first_title = pipeline.repo.get_chapter(book_id, chapters[0]).get("title", "") if chapters else ""
    if first_title.startswith("Section "):
        log(f"⚠️  No chapter headings found, so the book was split into {len(chapters)} sections of ~3,000 words.")
    sections = []
    for i, ch in enumerate(chapters, start=1):
        title = nice_chapter_title(pipeline.repo.get_chapter(book_id, ch).get("title"), ch)
        log(f"📖 Chapter {i}/{len(chapters)}: {title}")
        claims = pipeline.chapter_claims(ch, ctx)
        words = sum(len(r["text"].split()) for r in ctx.rows[ch])
        tw, npar = pipeline.target_words("chapter", words)
        wr = pipeline.write_claims(claims, ctx, LEVEL_TASKS["chapter"], title, tw, npar)
        sections.append({"heading": title, "chapter": ch, "words": words, "paragraphs": wr.paragraphs,
                         "mode": wr.mode})
    log(f"✅ Summarised {len(sections)} chapter(s)")
    return {"genre": ctx.genre, "family": ctx.family, "title": ctx.title, "sections": sections,
            "genre_info": ctx.genre_info, "stats": {"chapters": len(sections)}}


# =========================================================
# ONE BOOK
# =========================================================

def build_pipeline(args, generator, repo) -> BookSummarizationPipeline:
    cfg = PipelineConfig()
    if args.page_words:
        cfg.page_words = args.page_words
    if getattr(args, "thorough", False):
        cfg.writer_max_stages = 0
    pipeline = BookSummarizationPipeline(repo=repo, cfg=cfg, embedder=HashingEmbedder(), generator=generator)
    pipeline.writer.debug = getattr(args, "debug", False)
    return pipeline


def summarize_book(path: Path, summary_type: str, args, generator, repo, book: dict | None = None) -> dict:
    """Clean, ingest and summarise one Gutenberg book. Returns {"book", "out", "markdown", "up_to", "seconds"}."""
    t0 = time.time()
    book = book or load_gutenberg_book(path)
    meta, rep = dict(book["meta"]), book["report"]
    if rep["words"] < 100:
        raise ValueError(f"only {rep['words']} words of book text after cleaning (empty or not a Gutenberg book?)")
    if args.title:
        meta["title"] = args.title
    if args.author:
        meta["author"] = args.author
    meta["genre"] = args.genre or ""
    log(f"📘 {meta['title']}" + (f" — {meta['author']}" if meta.get("author") else "")
        + (f"  [PG #{meta['gutenberg_id']}]" if meta.get("gutenberg_id") else ""))
    removed = ", ".join(f"{k.replace('_', ' ')} {v}" for k, v in rep.items()
                        if k not in ("chapter_method", "toc_entries", "chapters", "words") and v)
    log(f"🧹 Removed: {removed or 'nothing'}")
    how = {"toc": "from the book's table of contents", "headings": "from chapter headings",
           "sections": "no headings, ~3,000-word sections"}[rep["chapter_method"]]
    log(f"📑 {rep['chapters']} chapter(s) {how}, {rep['words']:,} words"
        + (f", {len(meta['parts'])} part(s)" if meta.get("parts") else ""))

    pipeline = build_pipeline(args, generator, repo)
    log(f"🗂️  Ingesting and indexing the book ({pipeline.cfg.page_words}-word chunks)...")
    pipeline.ingest(meta, book["text"], chapters=book["chapters"])
    book_id = meta["book_id"]
    n_chunks = repo.db.execute("SELECT COUNT(*) FROM chunks WHERE book_id=?", (book_id,)).fetchone()[0]
    n_ch = repo.get_book(book_id)["total_chapters"]
    log(f"🧱 {n_chunks} chunk(s), {n_ch} chapter(s)")
    up_to = args.up_to
    if up_to and up_to > n_ch:
        log(f"⚠️  --up-to {up_to} is past the last chapter ({n_ch}); using the whole book")
        up_to = None

    genre = args.genre or ""
    if summary_type == "gist":
        out = summarize_gist(pipeline, book_id, genre, up_to)
    elif summary_type == "blurb":
        out = summarize_blurb(pipeline, book_id, genre, up_to, n_ch)
    elif summary_type == "page":
        out = summarize_txt_pages(pipeline, book_id, genre, args.intent, up_to)
    else:
        out = summarize_txt_chapters(pipeline, book_id, genre, args.intent, up_to)
    out["title"] = meta["title"]
    md = to_markdown(out, summary_type, up_to)
    return {"book": {**book, "meta": meta}, "out": out, "markdown": md, "up_to": up_to,
            "seconds": time.time() - t0}


def mongo_document(result: dict, summary_type: str, generator) -> dict:
    meta, out = result["book"]["meta"], result["out"]
    return mongo_safe({
        "book_id": meta["book_id"],
        "summary_type": summary_type,
        "title": meta["title"],
        "author": meta.get("author", ""),
        "genre": out["genre"],
        "family": out["family"],
        "genre_confidence": round(out["genre_info"].confidence, 3),
        "genre_secondary": out["genre_info"].secondary,
        "genre_method": out["genre_info"].method,
        "source": "gutenberg",
        "gutenberg_id": meta.get("gutenberg_id") or None,
        "language": meta.get("language", "en"),
        "release_date": meta.get("release_date", ""),
        "source_file": meta.get("source_file"),
        "parts": meta.get("parts"),
        "chapter_method": result["book"]["report"].get("chapter_method"),
        "model": getattr(generator, "model_id", "extractive"),
        "spoiler_free_up_to": result["up_to"],
        "summary": result["markdown"],
        "sections": out["sections"],
        "stats": out["stats"],
        "created_at": datetime.now(timezone.utc),
    })


# =========================================================
# MAIN
# =========================================================

def parse_args(argv=None):
    ap = argparse.ArgumentParser(description="Summarize Project Gutenberg .txt books (one file or a folder).")
    ap.add_argument("path", help="A .txt file or a folder of .txt files")
    ap.add_argument("--type", dest="summary_type", choices=list(SUMMARY_TYPES), default=None,
                    help="gist | page | chapter | blurb (asks interactively if omitted)")
    ap.add_argument("--title", default=None, help="Override the title (single file only)")
    ap.add_argument("--author", default="", help="Override the author (single file only)")
    ap.add_argument("--genre", default="",
                    help="Skip detection and use this genre: " + ", ".join(g for g in GENRE_SALIENCE if g != "general"))
    ap.add_argument("--intent", default="default",
                    help="Focus for page/chapter summaries: default/plot/character/theme/ideas/quick_recap/study")
    ap.add_argument("--up-to", type=int, default=None, help="Spoiler-free: summarise only up to this chapter")
    ap.add_argument("--engine", choices=["auto", "ollama", "hf", "none"], default="auto",
                    help="auto = Ollama if it is running, else Hugging Face; none = no model")
    ap.add_argument("--ollama-model", default=OLLAMA_DEFAULT_MODEL, help=f"Ollama model (default {OLLAMA_DEFAULT_MODEL})")
    ap.add_argument("--ollama-host", default=OLLAMA_HOST)
    ap.add_argument("--ctx", type=int, default=8192, help="Ollama context size in tokens (default 8192)")
    ap.add_argument("--thorough", action="store_true", help="Read every selected note (more model calls, slower)")
    ap.add_argument("--model", "--generator", dest="model", default="auto",
                    help="Hugging Face engine: 'auto' (best free Qwen3 for your hardware) or a model id; "
                         "'none' = no model")
    ap.add_argument("--4bit", dest="four_bit", action="store_true", help="Load the model in 4-bit (NVIDIA GPU + bitsandbytes)")
    ap.add_argument("--page-words", type=int, default=None, help="Chunk size in words (default 400)")
    ap.add_argument("--db", default="data/runtime.sqlite3")
    ap.add_argument("--out", default=None,
                    help="Also save Markdown: a file for one book, or a folder (one .md per book) for a folder")
    ap.add_argument("--no-mongo", action="store_true", help="Print only, don't save to MongoDB")
    ap.add_argument("--force", action="store_true", help="Folder mode: re-summarise books already in MongoDB")
    ap.add_argument("--debug", action="store_true", help="Print every sentence the verifier rejects and why")
    return ap.parse_args(argv)


def connect_mongo(uri: str, database_name: str):
    log("🔌 Connecting to MongoDB...")
    client = import_module("pymongo").MongoClient(uri)
    client.admin.command("ping")
    return client[database_name]


def main(argv=None):
    args = parse_args(argv)
    summary_type = args.summary_type
    if summary_type is None:
        summary_type = choose_type_interactively() if sys.stdin.isatty() else "gist"
    log(f"\n🧾 Summary type: {SUMMARY_TYPES[summary_type]}")

    target = Path(args.path).resolve()
    if target.is_dir():
        files = sorted(p for p in target.iterdir() if p.suffix.lower() == ".txt" and p.is_file())
        if not files:
            raise FileNotFoundError(f"No .txt files in {target}")
        log(f"📚 Folder: {target} ({len(files)} book(s))")
        if args.title or args.author:
            log("⚠️  --title/--author are ignored in folder mode (each book's own metadata is used)")
            args.title, args.author = None, ""
    elif target.is_file():
        files = [target]
    else:
        raise FileNotFoundError(f"Not found: {target}")
    folder_mode = target.is_dir()

    load_dotenv()
    uri, database_name = os.getenv("MONGODB_URI"), os.getenv("MONGODB_DATABASE")
    if not args.no_mongo and (not uri or not database_name):
        raise RuntimeError("MONGODB_URI/MONGODB_DATABASE are missing from .env (or pass --no-mongo)")
    db = None if args.no_mongo else connect_mongo(uri, database_name)

    if args.db != ":memory:":
        Path(args.db).parent.mkdir(parents=True, exist_ok=True)
    repo = SQLiteRepository(args.db)
    generator = make_generator(args)

    done, skipped, failed = [], [], []
    t_all = time.time()
    for i, path in enumerate(files, start=1):
        if folder_mode:
            log(f"\n{'─' * 100}\n📗 Book {i}/{len(files)}: {path.name}")
        try:
            book = load_gutenberg_book(path)
            book_id = book["meta"]["book_id"]
            if db is not None and folder_mode and not args.force and db[os.getenv("MONGO_COLLECTION", "summaries")].find_one(
                    {"book_id": book_id, "summary_type": summary_type, "spoiler_free_up_to": args.up_to}, {"_id": 1}):
                log(f"⏭️  Already in MongoDB ({book_id}, {summary_type}, up_to={args.up_to}); skipped")
                skipped.append(path.name)
                continue
            res = summarize_book(path, summary_type, args, generator, repo, book)
        except Exception as e:                    # one bad book never stops the folder
            if not folder_mode:
                raise
            log(f"❌ Failed: {path.name}: {e}")
            if args.debug:
                traceback.print_exc()
            failed.append((path.name, str(e)))
            continue

        md, out = res["markdown"], res["out"]
        print("\n" + "=" * 100 + "\n")
        print(to_terminal(md))
        print("=" * 100)
        modes = [s.get("mode") for s in out["sections"]]
        log(f"🏷️  Genre: {GENRE_LABELS.get(out['genre'], out['genre'])}   🧩 Sections: {len(out['sections'])}   "
            f"✍️  Written by model: {sum(m in ('llm', 'llm-staged') for m in modes)}/{len(modes)}   "
            f"⏱️  {res['seconds']:.1f}s")

        if args.out:
            p = Path(args.out)
            if folder_mode or p.suffix.lower() != ".md":
                p = p / f"{res['book']['meta']['book_id']}_{summary_type}.md"
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(md, encoding="utf-8")
            log(f"💾 Saved Markdown: {p}")

        if db is None:
            log("💾 Skipped MongoDB (--no-mongo)")
        else:
            doc = mongo_document(res, summary_type, generator)
            # one document per (book, summary type, spoiler boundary) so they never overwrite each other
            db[os.getenv("MONGO_COLLECTION", "summaries")].replace_one({"book_id": doc["book_id"], "summary_type": summary_type,
                                  "spoiler_free_up_to": res["up_to"]}, doc, upsert=True)
            log(f"✅ Saved to MongoDB: {database_name}.{os.getenv('MONGO_COLLECTION', 'summaries')} (book_id={doc['book_id']}, summary_type={summary_type})")
        done.append(path.name)

    if folder_mode:
        log(f"\n{'═' * 100}\n📊 Report: ✅ done {len(done)}   ⏭️  skipped {len(skipped)}   ❌ failed {len(failed)}   "
            f"⏱️  {time.time() - t_all:.0f}s")
        for name in done:
            log(f"   ✅ {name}")
        for name in skipped:
            log(f"   ⏭️  {name}")
        for name, err in failed:
            log(f"   ❌ {name}: {err}")
    return done, skipped, failed


if __name__ == "__main__":
    main()
