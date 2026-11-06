"""
Polish saved booksum summaries with a cloud LLM and store the result next to the original as `refined_summary`.

The local model's `summary` is never changed. The cloud model only sees that summary, never the book, so a
spoiler-free summary stays spoiler-free. A rewrite that brings in a name the summary does not contain is rejected.

    python refine_summaries.py --text "paste any messy summary here" --type chapter    # test the key, no MongoDB
    python refine_summaries.py --dry-run                                               # what would be refined
    python refine_summaries.py                                                         # up to DAILY_LIMIT today
    python refine_summaries.py --limit 5
    python refine_summaries.py --force                                                 # redo refined ones too

.env (next to this file):
    LLM_PROVIDER=groq            # or xai
    GROQ_API_KEY=...             # XAI_API_KEY=... for xai
    LLM_MODEL=...                # optional, required for xai
    DAILY_LIMIT=50
    MONGODB_URI=...              # MONGO_URI also works
    MONGODB_DATABASE=...         # MONGO_DB also works
    MONGO_COLLECTION=summaries
    FIELD_TEXT=summary  FIELD_TYPE=summary_type  FIELD_TITLE=title

The daily limit counts documents refined since midnight UTC, so running twice in a day never goes over it.
"""

from __future__ import annotations

import argparse
import os
import re
import sys
import time

from datetime import datetime, timezone
from importlib import import_module
from pathlib import Path

PROVIDERS = {
    "groq": {"base_url": "https://api.groq.com/openai/v1", "key": "GROQ_API_KEY",
             "model": "openai/gpt-oss-120b"},
    "xai": {"base_url": "https://api.x.ai/v1", "key": "XAI_API_KEY", "model": ""},
}
MAX_CHUNK_CHARS = 12000     # long page/chapter summaries are refined a few sections at a time
RETRIES = 4
MIN_KEEP_RATIO = 0.1        # raw copied text shrinks a lot when cleaned up; below this the reply is broken, not edited

SYSTEM = """You are a careful copy editor for book summaries. Rewrite the summary you are given so it reads clearly.

Rules:
- Use only facts already in the summary. Never add events, names, places, dates, themes or opinions.
- Never use outside knowledge of the book, even if you recognise it. Do not reveal anything the summary does not say.
- Turn raw quotations and first-person narration into plain third-person summary.
- Remove repeated sentences and leftover fragments. Fix grammar and broken punctuation.
- Keep every line starting with "#" exactly as written, in the same order, and keep each section under its heading.
- No praise, no preamble, no notes about what you changed. Output only the rewritten summary."""

# Blurbs are written from the summary with the prompt in blurb_prompt.txt, used word for word for every book.
# The same file is the Qwen blurb task in run_pdf.py. Code only checks the result (length, no new names).
BLURB_PROMPT_FILE = Path(__file__).with_name("blurb_prompt.txt")


def blurb_system() -> str:
    """The blurb prompt, read fresh each time so edits to blurb_prompt.txt apply without a restart."""
    return BLURB_PROMPT_FILE.read_text(encoding="utf-8").strip()


BLURB_WORDS = (100, 150)
BLURB_ACCEPT = (80, 175)    # a little slack; outside this the reply is not a blurb

TYPE_HINTS = {
    "gist": "This is a whole-book gist. Keep the sections distinct and do not repeat one section in another.",
    "chapter": "This is a chapter-by-chapter summary. Keep each chapter's events under its own heading.",
    "page": "This is a passage-by-passage summary. Keep one short paragraph per heading.",
    "blurb": "This is a back-cover blurb. Keep it inviting, and do not resolve any open question.",
}


def log(msg: str) -> None:
    print(msg, flush=True)


def load_env() -> None:
    try:
        import_module("dotenv").load_dotenv(Path(__file__).resolve().parent / ".env")
    except ImportError:
        pass


def env(*names: str, default: str = "") -> str:
    for n in names:
        if os.getenv(n):
            return os.environ[n]
    return default


def make_client():
    """(client, model) for the provider in LLM_PROVIDER. Raises with a plain message when something is missing."""
    provider = env("LLM_PROVIDER", default="groq").lower()
    if provider not in PROVIDERS:
        raise RuntimeError(f"LLM_PROVIDER must be one of {', '.join(PROVIDERS)}, not '{provider}'")
    p = PROVIDERS[provider]
    key, model = env(p["key"]), env("LLM_MODEL", default=p["model"])
    if not key:
        raise RuntimeError(f"{p['key']} is missing from .env")
    if not model:
        raise RuntimeError(f"Set LLM_MODEL in .env to a model listed in the {provider} console")
    try:
        OpenAI = import_module("openai").OpenAI
    except ImportError as e:
        raise RuntimeError("The openai package is missing: pip install openai") from e
    return OpenAI(api_key=key, base_url=p["base_url"]), model


def chat(client, model: str, system: str, user: str) -> str:
    """One completion, waiting and retrying when the provider says we are going too fast."""
    for attempt in range(RETRIES + 1):
        try:
            r = client.chat.completions.create(model=model, temperature=0.2, messages=[
                {"role": "system", "content": system}, {"role": "user", "content": user}])
            if r.choices[0].finish_reason == "length":
                raise ValueError("the model's reply was cut off")
            return (r.choices[0].message.content or "").strip()
        except Exception as e:
            if getattr(e, "status_code", None) != 429 or attempt == RETRIES:
                raise
            wait = 20 * (attempt + 1)
            log(f"⏳ Rate limited, waiting {wait}s...")
            time.sleep(wait)
    return ""


# =========================================================
# REFINING
# =========================================================

def split_chunks(text: str, limit: int = MAX_CHUNK_CHARS) -> list[str]:
    """Whole sections, at most ~limit characters per request."""
    sections = re.split(r"(?m)^(?=## )", text)
    chunks, cur = [], ""
    for s in sections:
        if cur and len(cur) + len(s) > limit:
            chunks.append(cur)
            cur = ""
        cur += s
    return chunks + [cur] if cur else chunks


def split_header(text: str) -> tuple[str, str]:
    """(the '# Title' + subtitle block, the rest). The header is ours, so it is not sent to the model."""
    m = re.search(r"(?m)^## ", text)
    if text.startswith("# ") and m:
        return text[:m.start()], text[m.start():]
    return "", text


# Titles and ranks are not names: "Inspector Lestrade" is fine when the notes say "Lestrade".
TITLE_WORDS = {"inspector", "professor", "doctor", "captain", "sergeant", "detective", "lord", "lady", "sir", "count",
               "countess", "king", "queen", "prince", "princess", "uncle", "aunt", "father", "mother", "mr", "mrs"}


def new_names(source: str, refined: str) -> list[str]:
    """Capitalised words used mid-sentence in the rewrite that the source never mentions."""
    known = set(re.findall(r"[a-z]+", source.lower()))
    found = re.findall(r"(?<=[a-z,;:] )[A-Z][a-z]{2,}", refined)
    known |= TITLE_WORDS
    stems = [k for k in known if len(k) >= 5]  # "Transylvanian" is fine when the source says "Transylvania"
    return sorted({w for w in found if w.lower() not in known and not any(w.lower().startswith(k) for k in stems)})


def same_headings(source: str, refined: str) -> bool:
    heads = lambda t: re.findall(r"(?m)^#+ .*$", t)
    return heads(source) == heads(refined)


def blurb_text(reply: str) -> str:
    """The blurb without any heading the model added; ValueError when its length is far from 100-150 words."""
    text = re.sub(r"(?m)^#+ .*$", "", reply).strip()
    words = len(text.split())
    if not BLURB_ACCEPT[0] <= words <= BLURB_ACCEPT[1]:
        raise ValueError(f"the blurb is {words} words, not {BLURB_WORDS[0]}-{BLURB_WORDS[1]}")
    return text


def blurb_notes(outline: str, notes: str) -> str:
    """The blurb writer's input: the book's outline (who the hero is, the central conflict) plus notes from its text."""
    notes = re.sub(r"(?m)^#+ .*$", "", notes).strip()
    if not outline.strip():
        return notes
    return ("What the whole book is about (catalog outline; it may tell how the story ends, which the blurb must "
            "not reveal):\n" + outline.strip() +
            "\n\nNotes from the book's text:\n" + notes)


def blurb_from_notes(notes: str, ask) -> str:
    """Writes a blurb (no heading) from a whole-book summary with the blurb prompt, word for word.
    Rejected (ValueError) when it is far from 100-150 words or names something the notes never mention."""
    text = blurb_text(ask(blurb_system(), notes.strip()))
    bad = new_names(notes, text)
    if bad:  # one more try, naming what to leave out; the prompt itself stays as written
        retry = notes.strip() + "\n\n(Use only names and places that appear above. Leave out: " + ", ".join(bad) + ".)"
        text = blurb_text(ask(blurb_system(), retry))
        bad = new_names(notes, text)
    if bad:
        raise ValueError("the blurb adds names that are not in the summary: " + ", ".join(bad[:5]))
    return text


def refine_text(text: str, summary_type: str, ask) -> str:
    """ask(system, user) -> reply. Raises ValueError when a rewrite cannot be trusted."""
    header, body = split_header(text.strip())
    blurb = summary_type == "blurb"
    system = blurb_system() if blurb else SYSTEM + "\n\n" + TYPE_HINTS.get(summary_type, "")
    out = []
    for chunk in split_chunks(body):
        reply = ask(system, chunk.strip()).strip()
        if blurb:
            # one heading only: whatever the model did with it, the blurb goes back under "## Blurb"
            text_only = blurb_text(reply)
            heading = re.search(r"(?m)^## .*$", chunk)
            reply = (heading.group(0) + "\n\n" if heading else "") + text_only
        elif len(reply.split()) < MIN_KEEP_RATIO * len(chunk.split()):
            raise ValueError("the rewrite is far shorter than the summary")
        bad = new_names(chunk, reply)
        if bad:
            raise ValueError("the rewrite adds names that are not in the summary: " + ", ".join(bad[:5]))
        if not same_headings(chunk, reply):
            raise ValueError("the rewrite changed the headings")
        out.append(reply)
    return header + "\n\n".join(out) + "\n"


# =========================================================
# MONGODB
# =========================================================

def collection():
    uri, name = env("MONGODB_URI", "MONGO_URI"), env("MONGODB_DATABASE", "MONGO_DB")
    if not uri or not name:
        raise RuntimeError("MONGODB_URI and MONGODB_DATABASE are missing from .env")
    client = import_module("pymongo").MongoClient(uri, serverSelectionTimeoutMS=5000)
    client.admin.command("ping")
    return client[name][env("MONGO_COLLECTION", default="summaries")]


def pending_query(field_text: str, force: bool) -> dict:
    q: dict = {field_text: {"$type": "string", "$ne": ""}}
    if not force:
        q["refined_summary"] = {"$exists": False}
    return q


def refined_today(col, now: datetime | None = None) -> int:
    now = now or datetime.now(timezone.utc)
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    return col.count_documents({"refined_at": {"$gte": midnight}})


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Polish saved summaries with a cloud LLM (Groq or xAI).")
    ap.add_argument("--text", help="Refine this text and print it; MongoDB is not touched")
    ap.add_argument("--type", default="chapter", help="Summary type for --text: gist, chapter, page or blurb")
    ap.add_argument("--dry-run", action="store_true", help="List what would be refined; no LLM calls, no writes")
    ap.add_argument("--limit", type=int, default=None, help="Refine at most this many (default: DAILY_LIMIT)")
    ap.add_argument("--force", action="store_true", help="Also redo summaries that are already refined")
    args = ap.parse_args(argv)
    load_env()

    def ask_with(client, model):
        return lambda system, user: chat(client, model, system, user)

    if args.text:
        client, model = make_client()
        log(f"🌐 Using {model}")
        print("\n" + refine_text(args.text, args.type, ask_with(client, model)))
        return 0

    field_text = env("FIELD_TEXT", default="summary")
    field_type = env("FIELD_TYPE", default="summary_type")
    field_title = env("FIELD_TITLE", default="title")
    daily = args.limit if args.limit is not None else int(env("DAILY_LIMIT", default="50"))
    col = collection()
    today = refined_today(col)
    room = daily if args.limit is not None else max(0, daily - today)
    query = pending_query(field_text, args.force)
    total = col.count_documents(query)
    log(f"📚 {col.database.name}.{col.name}: {total} to refine, {today} refined today, room for {room}")
    docs = list(col.find(query, {field_text: 1, field_type: 1, field_title: 1}).limit(room)) if room else []

    if args.dry_run:
        for d in docs:
            log(f"   • {d.get(field_title, d['_id'])} [{d.get(field_type, '?')}] {len(d[field_text].split())} words")
        log("🧪 Dry run: nothing was changed")
        return 0
    if not docs:
        log("✅ Nothing to do" if not total else "🛑 Daily limit reached, run again tomorrow")
        return 0

    client, model = make_client()
    log(f"🌐 Using {model}")
    done, failed = 0, 0
    for i, d in enumerate(docs, start=1):
        name, kind = d.get(field_title, d["_id"]), d.get(field_type, "chapter")
        log(f"✍️  {i}/{len(docs)}: {name} [{kind}]")
        try:
            text = refine_text(d[field_text], kind, ask_with(client, model))
        except ValueError as e:        # not trusted: the document stays as it was and is tried again next run
            log(f"⚠️  Skipped: {e}")
            failed += 1
            continue
        col.update_one({"_id": d["_id"]}, {"$set": {"refined_summary": text, "refined_model": model,
                                                    "refined_at": datetime.now(timezone.utc)}})
        done += 1
    log(f"📊 Report: ✅ refined {done}   ⚠️  skipped {failed}   📚 left {max(0, total - done)}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except RuntimeError as e:
        log(f"❌ {e}")
        sys.exit(1)
