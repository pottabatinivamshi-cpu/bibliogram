"""
Summarize a PDF book with the booksum pipeline and store the result in MongoDB.

Four summary types, picked by the user:

    gist     Overview + plot/argument + main characters/key ideas + what it is about / takeaways
             (headings and focus adapt to the detected genre, e.g. "The case" for a mystery, "Dharma and teachings"
             for a Hindu epic, "Takeaways" for self-help)
    page     one paragraph per real PDF page
    chapter  one or more paragraphs per detected chapter
    blurb    back-cover blurb: hook, main character(s), stakes, open question. Spoiler-free (fiction only reads the
             first ~40% of the book unless --up-to is given)

Pipeline: PDF -> cleaner (drops copyright, contents, epigraphs, acknowledgments, index...) -> parser (chapters, parts)
-> genre detection (14 genres, weighted keywords, chapter votes, LLM tie-break) -> sentence selection -> paragraph
writing by a local Qwen3 model -> sentence-level verification against the book.

Engines (all free, local):
    ollama  Ollama app running qwen3:4b-instruct  (fastest on small GPUs; install from ollama.com, then:
            ollama pull qwen3:4b-instruct)
    hf      Hugging Face transformers (model picked for your hardware, 4-bit on 4-8 GB GPUs)
    none    no model: extractive paragraphs (original sentences)
    auto    ollama if it is running, otherwise hf   (default)

Examples (run from the project root):
    python run_pdf.py "data/books/my_book.pdf" --type gist
    python run_pdf.py "data/books/my_book.pdf" --type chapter --out summaries/my_book_chapters.md
    python run_pdf.py "data/books/my_book.pdf" --type gist --up-to 5            # spoiler-free up to chapter 5
    python run_pdf.py "data/books/my_book.pdf" --type gist --engine none --no-mongo
    python run_pdf.py "data/books/my_book.pdf" --genre psychological_thriller    # skip genre detection
    python run_pdf.py "data/books/my_book.pdf" --debug                          # show every rejected sentence
    python run_pdf.py "data/books/my_book.pdf" --type blurb
    python run_pdf.py "data/books/my_book.pdf" --type gist --thorough            # slower, reads every note

If --type is left out you get a menu.
"""

from __future__ import annotations

import argparse
import os
import re
import sys
import textwrap
import time

from collections import defaultdict
from dataclasses import asdict, is_dataclass
from datetime import datetime, timezone
from enum import Enum
from importlib import import_module
from pathlib import Path

try:
    PdfReader = import_module("pypdf").PdfReader
except ImportError:
    PdfReader = import_module("PyPDF2").PdfReader

from booksum.backends import (OLLAMA_DEFAULT_MODEL, OLLAMA_HOST, ExtractiveGenerator, HashingEmbedder, HFGenerator,
                              OllamaGenerator, ollama_available)
from booksum.cleaner import clean_pages
from booksum.config import PipelineConfig
from booksum.database import SQLiteRepository
from booksum.pipeline import LEVEL_TASKS, BookSummarizationPipeline
from booksum.profiles import GENRE_LABELS, GENRE_SALIENCE, genre_task, gist_sections
from booksum.schema import SummaryRequest
from booksum.summarizer import SalienceScorer, character_cards, mmr_select
from booksum.utils import split_sentences
from booksum.writer import Evidence


SUMMARY_TYPES = {
    "gist": "Gist of the book (overview, plot, main characters, what it's about)",
    "page": "Page-by-page summary",
    "chapter": "Chapter-wise summary",
    "blurb": "Blurb (back-cover style, spoiler-free)",
}


# =========================================================
# SMALL HELPERS
# =========================================================

def log(msg: str) -> None:
    print(msg, flush=True)


def load_dotenv() -> None:
    env_path = Path.cwd() / ".env"
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.removeprefix("export ").strip()
        if not key or key in os.environ:
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in {'"', "'"}:
            value = value[1:-1]
        os.environ[key] = value


def extract_pdf_pages(path: Path) -> list[str]:
    reader = PdfReader(str(path))
    pages = [(page.extract_text() or "") for page in reader.pages]
    if not any(p.strip() for p in pages):
        raise RuntimeError("No text could be extracted from this PDF. It may be scanned/image-only and will need OCR.")
    return pages


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:80] or "book"


def mongo_safe(value):
    if value is None:
        return None
    if isinstance(value, (str, int, float, bool, datetime)):
        return value
    if isinstance(value, Enum):
        return mongo_safe(value.value)
    if isinstance(value, dict):
        return {str(k): mongo_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set, frozenset)):
        return [mongo_safe(v) for v in value]
    if is_dataclass(value):
        return mongo_safe(asdict(value))
    if hasattr(value, "__dict__"):
        return mongo_safe(vars(value))
    return str(value)


def choose_type_interactively() -> str:
    keys = list(SUMMARY_TYPES)
    print("\n📚 What kind of summary do you want?\n")
    for i, k in enumerate(keys, start=1):
        print(f"  {i}. {SUMMARY_TYPES[k]}")
    while True:
        choice = input(f"\nEnter 1-{len(keys)}: ").strip().lower()
        if choice.isdigit() and 1 <= int(choice) <= len(keys):
            return keys[int(choice) - 1]
        if choice in SUMMARY_TYPES:
            return choice
        print("❌ Not a valid option, try again.")


def nice_chapter_title(raw: str, number: int) -> str:
    """The parser already builds titles like "Part Two · Chapter One: The Trial"; only tidy older plain ones."""
    t = " ".join((raw or "").split())
    if not t:
        return f"Chapter {number}"
    m = re.match(r"(?i)^(chapter\s+[\w-]+)[\s.:\-–—]+(.+)$", t)
    if m and ": " not in t and " · " not in t:
        return f"{m.group(1).title()}: {m.group(2).strip()}"
    return t


# =========================================================
# SENTENCE -> REAL PDF PAGE MAPPING
# =========================================================

def map_sentences_to_pdf_pages(rows: list[dict], pdf_pages: list[str]) -> dict[int, int]:
    """sent_id -> 1-based PDF page. The pipeline paginates by word count, which is not what a reader means by a
    page, so every stored sentence is located inside the whitespace-normalised PDF text (searching forward only)."""
    starts, parts, pos = [], [], 0
    for i, raw in enumerate(pdf_pages, start=1):
        norm = re.sub(r"\s+", " ", raw).strip()
        if not norm:
            continue
        starts.append((pos, i))
        parts.append(norm)
        pos += len(norm) + 1
    full = " ".join(parts)
    page_of: dict[int, int] = {}
    cursor = 0
    last_page = starts[0][1] if starts else 1
    for r in rows:
        at = full.find(r["text"][:60], cursor)
        if at == -1:
            page_of[r["sent_id"]] = last_page
            continue
        page = last_page
        for start, pno in starts:
            if start <= at:
                page = pno
            else:
                break
        page_of[r["sent_id"]] = page
        last_page = page
        cursor = at + 1
    return page_of


# =========================================================
# CONTEXT
# =========================================================

def make_request(book_id: str, up_to: int | None, intent: str, genre: str | None, level: str = "book") -> SummaryRequest:
    if up_to:
        return SummaryRequest(book_id=book_id, level=level, boundary_mode="current_chapter", current_chapter=up_to,
                              intent=intent, genre_override=genre or None)
    return SummaryRequest(book_id=book_id, level=level, boundary_mode="full", intent=intent,
                          genre_override=genre or None)


def top_sentences(pipeline, ctx, intent: str, k: int, must_mention: str | None = None) -> list:
    """Best k sentences of the visible book under a given intent (diverse, in reading order)."""
    scorer = SalienceScorer(ctx.genre, intent, ctx.mem, pipeline.cfg, embedder=pipeline.emb)
    rows = [r for ch in sorted(ctx.rows) for r in ctx.rows[ch]]
    if must_mention:
        key = must_mention.split()[-1]
        rows = [r for r in rows if key in r["text"]]
    if not rows:
        return []
    units = scorer.score_rows(rows)
    pool = sorted(units, key=lambda u: -u.score)[: k * 5]
    return mmr_select(pool, k, pipeline.emb, pipeline.cfg.mmr_lambda)


def units_to_evidence(units) -> list[Evidence]:
    return [Evidence(u.text, u.chapter, u.page, u.sent_id) for u in sorted(units, key=lambda u: (u.chapter, u.idx))]


def not_used(evidence: list[Evidence], used: set[str]) -> list[Evidence]:
    """Without a model the writer can only reuse source sentences, so keep sections from repeating each other."""
    fresh = [e for e in evidence if e.text not in used]
    return fresh or evidence


def write_ev(pipeline, ctx, evidence, task, label, target, n_par, extra=None, people=True):
    return pipeline.writer.write(evidence, task, title=ctx.title, genre=ctx.genre, family=ctx.family,
                                 section_label=label, people_notes=pipeline.people_notes(ctx) if people else "",
                                 boundary_note=pipeline.boundary_note(ctx), target_words=target,
                                 n_paragraphs=n_par, extra_support=extra, known_names=pipeline.known_names(ctx))


def log_genre(ctx) -> None:
    gi = ctx.genre_info
    if gi.method == "user":
        log(f"🏷️  Genre: {GENRE_LABELS.get(gi.genre, gi.genre)} (set with --genre)")
        return
    how = {"keywords": "keywords", "keywords+llm": "keywords + model tie-break", "style": "writing style"}[gi.method]
    log(f"🏷️  Genre: {GENRE_LABELS.get(gi.genre, gi.genre)} [{gi.genre}] · confidence {gi.confidence:.0%} · via {how}")
    if gi.secondary:
        log(f"   ↳ secondary: {GENRE_LABELS.get(gi.secondary, gi.secondary)} ({gi.scores.get(gi.secondary, 0):.0%})")
    ranked = sorted(gi.scores.items(), key=lambda kv: -kv[1])[:4]
    if ranked and ranked[0][1] > 0:
        log("   ↳ scores: " + ", ".join(f"{g} {v:.0%}" for g, v in ranked))
    if gi.top_keywords:
        log("   🔑 top keywords: " + ", ".join(f"{w}({c}×{wt})" for w, c, wt in gi.top_keywords[:8]))
    if gi.uncertain and gi.method == "keywords":
        log("   ⚠️  genre unclear; pass --genre to set it yourself")


# =========================================================
# SUMMARY TYPES
# =========================================================

def summarize_gist(pipeline, book_id: str, genre: str, up_to: int | None) -> dict:
    base = pipeline.context(make_request(book_id, up_to, "default", genre))
    fam = base.family
    plan = {key: (heading, intent) for key, heading, intent in gist_sections(base.genre)}
    log_genre(base)
    sections: dict[str, dict] = {}

    # 1) main line: plot / core argument / what happened
    heading, intent = plan["plot"]
    log(f"🧭 Gist 1/4: {heading.lower()}...")
    res = pipeline.summarize(make_request(book_id, up_to, intent, genre))
    sections["plot"] = {"heading": heading, "paragraphs": res.paragraphs, "mode": res.stats.get("writer_mode")}
    can_write = pipeline.writer.can_write
    used = {c.text for c in res.claims} if not can_write else set()
    book_words = sum(len(r["text"].split()) for ch in base.rows.values() for r in ch)

    # 2) people / key ideas
    heading, intent = plan["people"]
    log(f"🧑‍🤝‍🧑 Gist 2/4: {heading.lower()}...")
    ctx = pipeline.context(make_request(book_id, up_to, intent, genre))
    ev: list[Evidence] = []
    n_items = 4
    if fam in ("fiction", "history", "religion", "general"):
        leads = [c["name"] for c in character_cards(ctx.mem, k=5) if ctx.mem.centrality(c["name"]) > 0][:5]
        leads = leads or [c["name"] for c in character_cards(ctx.mem, k=3)]
        for name in leads:
            ev += units_to_evidence(top_sentences(pipeline, ctx, intent, 4, must_mention=name))
        n_items = max(1, len(leads))
    if not ev:
        ev = units_to_evidence(top_sentences(pipeline, ctx, "ideas", 12))
    ev = sorted({e.sent_id: e for e in ev}.values(), key=lambda e: (e.chapter, e.sent_id or 0))
    task = genre_task(base.genre, "people")
    if not can_write:
        ev = not_used(ev, used)
    wr = write_ev(pipeline, ctx, ev, task, heading, min(70 * n_items, 350), n_items)
    used |= {s["text"] for s in wr.sentences} if not can_write else set()
    sections["people"] = {"heading": heading, "paragraphs": wr.paragraphs, "mode": wr.mode}

    # 3) what it is about / takeaways
    heading, intent = plan["about"]
    log(f"🎯 Gist 3/4: {heading.lower()}...")
    ctx = pipeline.context(make_request(book_id, up_to, intent, genre))
    units = top_sentences(pipeline, ctx, intent, 10)
    ev = units_to_evidence(units)
    if fam == "fiction":   # central conflicts tracked by Book Memory
        known = {e.sent_id for e in ev}
        for c in ctx.mem.open_conflicts()[:2] + ctx.mem.resolved_between(0, ctx.boundary.max_chapter)[:2]:
            if c["sent_id"] not in known:
                ev.append(Evidence(c["text"], c["opened"], 0, c["sent_id"]))
    if not can_write:
        ev = not_used(ev, used)
    wr = write_ev(pipeline, ctx, ev, genre_task(base.genre, "about"), heading, 140, 1)
    sections["about"] = {"heading": heading, "paragraphs": wr.paragraphs, "mode": wr.mode}

    # 4) overview, written last from everything above (already verified) + the most central sentences
    log("🧾 Gist 4/4: overview...")
    central = units_to_evidence(top_sentences(pipeline, base, "default", 5))
    if can_write:   # the model condenses the verified sections; written sentences become evidence
        written = [p for s in sections.values() for p in s["paragraphs"]]
        ev = [Evidence(t) for p in written for t in split_sentences(p)] + central
    else:           # no model: the three most central sentences of the book
        ev = central[:3]
    stop = (f" Stop at the end of chapter {base.boundary.max_chapter}; reveal nothing later."
            if base.boundary.max_chapter < base.total_chapters else "")
    task = ("Write a 3-4 sentence overview for someone who has not read the book: what it is about, who or what it "
            "centres on, and its main outcome or takeaway." + stop)
    wr = write_ev(pipeline, base, ev, task, "Overview", 90, 1, people=False)
    overview = {"heading": plan["overview"][0], "paragraphs": wr.paragraphs, "mode": wr.mode}

    ordered = [overview, sections["plot"], sections["people"], sections["about"]]
    return {"genre": base.genre, "family": fam, "title": base.title, "sections": ordered, "genre_info": base.genre_info,
            "stats": {"book_words": book_words, "writer_modes": [s["mode"] for s in ordered]}}


BLURB_TONE = {
    "psychological_thriller": "tense and unsettling", "mystery_thriller": "suspenseful", "horror": "dark and dreadful",
    "romance_love": "warm and longing", "fiction_adventure": "adventurous, with high stakes",
    "hindu_epic": "epic and mythic", "islamic_mughal": "grand and historical", "christian_western": "reflective",
    "biography": "human and personal", "military_warfare": "urgent", "historical_colonial": "vivid and historical",
    "science_academic": "curious and clear", "philosophy": "thoughtful", "self_help": "practical and encouraging",
}


from refine_summaries import blurb_system  # noqa: E402


def summarize_blurb(pipeline, book_id: str, genre: str, up_to: int | None, total_chapters: int) -> dict:
    """Back-cover blurb. Stories are read only up to ~40% so the model cannot see (or spoil) the ending."""
    probe = pipeline.context(make_request(book_id, None, "default", genre))
    log_genre(probe)
    fam = probe.family
    story = fam in ("fiction", "general", "history", "religion")
    limit = up_to or (max(1, round(0.4 * total_chapters)) if story and total_chapters > 2 else None)
    ctx = pipeline.context(make_request(book_id, limit, "default", genre)) if limit else probe
    log(f"📣 Writing the blurb" + (f" from chapters 1-{ctx.boundary.max_chapter} only (no spoilers)" if limit else ""))

    ev = units_to_evidence(top_sentences(pipeline, ctx, "default", 10))
    if story:
        leads = [c["name"] for c in character_cards(ctx.mem, k=3) if ctx.mem.centrality(c["name"]) > 0][:3]
        for name in leads:
            ev += units_to_evidence(top_sentences(pipeline, ctx, "default", 2, must_mention=name))
        known = {e.sent_id for e in ev}
        for c in ctx.mem.open_conflicts()[:3]:
            if c["sent_id"] not in known and c["opened"] <= ctx.boundary.max_chapter:
                ev.append(Evidence(c["text"], c["opened"], 0, c["sent_id"]))
    else:
        ev += units_to_evidence(top_sentences(pipeline, ctx, "ideas", 8))
    ev = sorted({(e.sent_id if e.sent_id is not None else e.text): e for e in ev}.values(),
                key=lambda e: (e.chapter, e.sent_id or 0))

    task = blurb_system()    # blurb_prompt.txt, word for word (same prompt as the Groq writer)
    wr = write_ev(pipeline, ctx, ev, task, "Blurb", 125, 2, people=story)   # 100-150 words
    return {"genre": ctx.genre, "family": fam, "title": ctx.title, "genre_info": probe.genre_info,
            "sections": [{"heading": "Blurb", "paragraphs": wr.paragraphs, "mode": wr.mode}],
            "stats": {"spoiler_free_up_to": ctx.boundary.max_chapter if limit else None}}


def summarize_pages(pipeline, book_id: str, pdf_pages: list[str], genre: str, intent: str, up_to: int | None) -> dict:
    ctx = pipeline.context(make_request(book_id, up_to, intent, genre))
    log_genre(ctx)
    rows = [r for ch in sorted(ctx.rows) for r in ctx.rows[ch]]
    page_of = map_sentences_to_pdf_pages(rows, pdf_pages)
    groups: dict[int, dict[int, list[dict]]] = defaultdict(lambda: defaultdict(list))
    for r in rows:
        groups[page_of[r["sent_id"]]][r["chapter_number"]].append(r)

    sections, total = [], len(pdf_pages)
    for pno in range(1, total + 1):
        if pno not in groups:
            continue
        page_rows = [r for ch in sorted(groups[pno]) for r in groups[pno][ch]]
        words = sum(len(r["text"].split()) for r in page_rows)
        if words < 8:
            log(f"⏭️  Page {pno}/{total}: only {words} words, skipped")
            continue
        log(f"📄 Page {pno}/{total}...")
        claims = []
        for ch, ch_rows in sorted(groups[pno].items()):
            claims += pipeline.passage_claims(ctx, ch_rows, ch)
        tw, npar = pipeline.target_words("page", words)
        wr = pipeline.write_claims(claims, ctx, LEVEL_TASKS["page"], f"Page {pno}", tw, npar)
        sections.append({"heading": f"Page {pno}", "page": pno, "chapters": sorted(groups[pno]),
                         "paragraphs": wr.paragraphs, "mode": wr.mode})
    log(f"✅ Summarised {len(sections)} page(s)")
    return {"genre": ctx.genre, "family": ctx.family, "title": ctx.title, "sections": sections,
            "genre_info": ctx.genre_info, "stats": {"pdf_pages": total, "pages_summarised": len(sections)}}


def summarize_chapters(pipeline, book_id: str, pdf_pages: list[str], genre: str, intent: str,
                       up_to: int | None) -> dict:
    ctx = pipeline.context(make_request(book_id, up_to, intent, genre))
    log_genre(ctx)
    chapters = sorted(ctx.rows)
    first_title = pipeline.repo.get_chapter(book_id, chapters[0]).get("title", "") if chapters else ""
    if first_title.startswith("Section "):
        log(f"⚠️  No 'Chapter N' headings found, so the book was split into {len(chapters)} sections of ~3,000 words.")
    rows = [r for ch in chapters for r in ctx.rows[ch]]
    page_of = map_sentences_to_pdf_pages(rows, pdf_pages)

    sections = []
    for i, ch in enumerate(chapters, start=1):
        title = nice_chapter_title(pipeline.repo.get_chapter(book_id, ch).get("title"), ch)
        log(f"📖 Chapter {i}/{len(chapters)}: {title}")
        claims = pipeline.chapter_claims(ch, ctx)
        words = sum(len(r["text"].split()) for r in ctx.rows[ch])
        tw, npar = pipeline.target_words("chapter", words)
        wr = pipeline.write_claims(claims, ctx, LEVEL_TASKS["chapter"], title, tw, npar)
        pr = [page_of[r["sent_id"]] for r in ctx.rows[ch]]
        pages = [min(pr), max(pr)] if pr else None
        span = "" if not pages else (f"  (page {pages[0]})" if pages[0] == pages[1] else f"  (pages {pages[0]}-{pages[1]})")
        sections.append({"heading": title + span, "chapter": ch,
                         "pdf_pages": pages, "paragraphs": wr.paragraphs, "mode": wr.mode})
    log(f"✅ Summarised {len(sections)} chapter(s)")
    return {"genre": ctx.genre, "family": ctx.family, "title": ctx.title, "sections": sections,
            "genre_info": ctx.genre_info, "stats": {"chapters": len(sections)}}


# =========================================================
# FORMATTING
# =========================================================

def to_markdown(out: dict, summary_type: str, up_to: int | None) -> str:
    sub = f"{GENRE_LABELS.get(out['genre'], out['genre'])} · {SUMMARY_TYPES[summary_type].split(' (')[0].lower()}"
    if up_to:
        sub += f" · spoiler-free up to chapter {up_to}"
    lines = [f"# {out['title']}", f"*{sub}*", ""]
    for s in out["sections"]:
        lines.append(f"## {s['heading']}")
        lines.append("")
        if s["paragraphs"]:
            for p in s["paragraphs"]:
                lines += [p, ""]
        else:
            lines += ["_Nothing could be summarised for this section._", ""]
    return "\n".join(lines).rstrip() + "\n"


def to_terminal(md: str, width: int = 100) -> str:
    out = []
    for line in md.split("\n"):
        if line.startswith("#") or not line.strip():
            out.append(line.replace("## ", "").replace("# ", "").upper() if line.startswith("#") else line)
        else:
            out.append(textwrap.fill(line, width=width))
    return "\n".join(out)


# =========================================================
# ENGINE
# =========================================================

def make_generator(args):
    engine = args.engine
    if engine == "none" or args.model.lower() == "none":
        log("⚡ No model: extractive paragraphs (source sentences, not paraphrased)")
        return ExtractiveGenerator()
    if engine == "auto":
        engine = "hf" if args.model not in ("auto", "") else ("ollama" if ollama_available(args.ollama_host) else "hf")
    if engine == "ollama":
        try:
            return OllamaGenerator(args.ollama_model, args.ollama_host, num_ctx=args.ctx)
        except Exception as e:
            log(f"⚠️  {e}")
            if args.engine == "ollama":
                log("⚡ Falling back to extractive paragraphs.")
                return ExtractiveGenerator()
            log("↪️  Trying the Hugging Face engine instead.")
    try:
        return HFGenerator(args.model, load_in_4bit=args.four_bit)
    except Exception as e:
        log(f"⚠️  Could not load model '{args.model}': {e}")
        log("⚡ Falling back to extractive paragraphs. Install with: pip install torch \"transformers>=4.51\" accelerate")
        return ExtractiveGenerator()


# =========================================================
# MAIN
# =========================================================

def main():
    ap = argparse.ArgumentParser(description="Summarize a PDF book.")
    ap.add_argument("pdf", help="Path to the PDF")
    ap.add_argument("--type", dest="summary_type", choices=list(SUMMARY_TYPES), default=None,
                    help="gist | page | chapter (asks interactively if omitted)")
    ap.add_argument("--title", default=None)
    ap.add_argument("--author", default="")
    ap.add_argument("--genre", default="",
                    help="Skip detection and use this genre: " + ", ".join(g for g in GENRE_SALIENCE if g != "general"))
    ap.add_argument("--intent", default="default",
                    help="Focus for page/chapter summaries: default/plot/character/theme/ideas/quick_recap/study")
    ap.add_argument("--up-to", type=int, default=None, help="Spoiler-free: summarise only up to this chapter")
    ap.add_argument("--engine", choices=["auto", "ollama", "hf", "none"], default="auto",
                    help="auto = Ollama if it is running, else Hugging Face; none = no model")
    ap.add_argument("--ollama-model", default=OLLAMA_DEFAULT_MODEL, help=f"Ollama model (default {OLLAMA_DEFAULT_MODEL})")
    ap.add_argument("--ollama-host", default=OLLAMA_HOST)
    ap.add_argument("--ctx", type=int, default=8192,
                    help="Ollama context size in tokens (default 8192; 6144 uses less GPU memory)")
    ap.add_argument("--thorough", action="store_true",
                    help="Read every selected note (more model calls, slower). Default: at most 3 stages per section")
    ap.add_argument("--model", "--generator", dest="model", default="auto",
                    help="Hugging Face engine: 'auto' (best free Qwen3 for your hardware) or a model id; "
                         "'none' = no model")
    ap.add_argument("--4bit", dest="four_bit", action="store_true", help="Load the model in 4-bit (NVIDIA GPU + bitsandbytes)")
    ap.add_argument("--page-words", type=int, default=None, help="Chunk size in words (default 400)")
    ap.add_argument("--db", default="data/runtime.sqlite3")
    ap.add_argument("--out", default=None, help="Also save the summary as a Markdown file")
    ap.add_argument("--no-mongo", action="store_true", help="Print only, don't save to MongoDB")
    ap.add_argument("--keep-matter", action="store_true",
                    help="Do not remove copyright / contents / acknowledgments / index pages")
    ap.add_argument("--debug", action="store_true", help="Print every sentence the verifier rejects and why")
    args = ap.parse_args()

    summary_type = args.summary_type
    if summary_type is None:
        summary_type = choose_type_interactively() if sys.stdin.isatty() else "gist"
    log(f"\n🧾 Summary type: {SUMMARY_TYPES[summary_type]}")

    pdf = Path(args.pdf).resolve()
    if not pdf.is_file():
        raise FileNotFoundError(f"PDF not found: {pdf}")

    load_dotenv()
    uri, database_name = os.getenv("MONGODB_URI"), os.getenv("MONGODB_DATABASE")
    if not args.no_mongo and (not uri or not database_name):
        raise RuntimeError("MONGODB_URI/MONGODB_DATABASE are missing from .env (or pass --no-mongo)")

    t0 = time.time()
    log(f"📥 Reading PDF: {pdf.name}")
    pdf_pages = extract_pdf_pages(pdf)
    log(f"🔤 Extracted {sum(len(p) for p in pdf_pages):,} characters across {len(pdf_pages)} page(s)")
    if not args.keep_matter:
        pdf_pages, clean_rep = clean_pages(pdf_pages)
        log(f"🧹 Removed: {clean_rep.summary()}")
    raw_text = "\n".join(pdf_pages).strip()

    book_id = slugify(pdf.stem)
    meta = {"book_id": book_id, "title": args.title or pdf.stem, "author": args.author, "genre": args.genre,
            "language": "en"}

    if args.db != ":memory:":
        Path(args.db).parent.mkdir(parents=True, exist_ok=True)
    repo = SQLiteRepository(args.db)

    cfg = PipelineConfig()
    if args.page_words:
        cfg.page_words = args.page_words
    if args.thorough:
        cfg.writer_max_stages = 0

    generator = make_generator(args)

    pipeline = BookSummarizationPipeline(repo=repo, cfg=cfg, embedder=HashingEmbedder(), generator=generator)
    pipeline.writer.debug = args.debug

    log(f"🗂️  Ingesting and indexing the book ({cfg.page_words}-word chunks)...")
    pipeline.ingest(meta, raw_text)
    n_chunks = repo.db.execute("SELECT COUNT(*) FROM chunks WHERE book_id=?", (book_id,)).fetchone()[0]
    n_ch = repo.get_book(book_id)["total_chapters"]
    log(f"🧱 {n_chunks} chunk(s), {n_ch} chapter(s)")
    if args.up_to and args.up_to > n_ch:
        log(f"⚠️  --up-to {args.up_to} is past the last chapter ({n_ch}); using the whole book")
        args.up_to = None

    genre = args.genre or ""
    if summary_type == "gist":
        out = summarize_gist(pipeline, book_id, genre, args.up_to)
    elif summary_type == "blurb":
        out = summarize_blurb(pipeline, book_id, genre, args.up_to, n_ch)
    elif summary_type == "page":
        out = summarize_pages(pipeline, book_id, pdf_pages, genre, args.intent, args.up_to)
    else:
        out = summarize_chapters(pipeline, book_id, pdf_pages, genre, args.intent, args.up_to)
    out["title"] = meta["title"]

    md = to_markdown(out, summary_type, args.up_to)
    print("\n" + "=" * 100 + "\n")
    print(to_terminal(md))
    print("=" * 100)
    modes = [s.get("mode") for s in out["sections"]]
    log(f"🏷️  Genre: {GENRE_LABELS.get(out['genre'], out['genre'])}   🧩 Sections: {len(out['sections'])}   "
        f"✍️  Written by model: {sum(m in ('llm', 'llm-staged') for m in modes)}/{len(modes)}   "
        f"⏱️  {time.time() - t0:.1f}s")

    if args.out:
        p = Path(args.out)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(md, encoding="utf-8")
        log(f"💾 Saved Markdown: {p}")

    if args.no_mongo:
        log("💾 Skipped MongoDB (--no-mongo)")
        return

    document = mongo_safe({
        "book_id": book_id,
        "summary_type": summary_type,
        "title": meta["title"],
        "author": meta["author"],
        "genre": out["genre"],
        "family": out["family"],
        "genre_confidence": round(out["genre_info"].confidence, 3),
        "genre_secondary": out["genre_info"].secondary,
        "genre_method": out["genre_info"].method,
        "source_file": pdf.name,
        "model": getattr(generator, "model_id", "extractive"),
        "spoiler_free_up_to": args.up_to,
        "summary": md,
        "sections": out["sections"],
        "stats": out["stats"],
        "created_at": datetime.now(timezone.utc),
    })
    log("🔌 Connecting to MongoDB...")
    client = import_module("pymongo").MongoClient(uri)
    client.admin.command("ping")
    db = client[database_name]
    # one document per (book, summary type, spoiler boundary) so they never overwrite each other
    db[os.getenv("MONGO_COLLECTION", "summaries")].replace_one({"book_id": book_id, "summary_type": summary_type, "spoiler_free_up_to": args.up_to},
                         document, upsert=True)
    log(f"✅ Saved to MongoDB: {database_name}.{os.getenv('MONGO_COLLECTION', 'summaries')} (book_id={book_id}, summary_type={summary_type})")


if __name__ == "__main__":
    main()