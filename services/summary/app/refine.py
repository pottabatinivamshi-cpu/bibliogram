"""Polishes a saved summary into readable prose with a cloud model (Groq by default), reusing refine_summaries.py.

The cloud model only sees the summary, never the book, and a rewrite that adds names or changes the headings is
rejected (refine_summaries.refine_text). Off when GROQ_API_KEY (or the provider's key) is not set: summaries are
then served as they are. DAILY_LIMIT in .env caps polished summaries per day (UTC), as in the command-line tool.
"""
from datetime import datetime, timedelta, timezone

import refine_summaries as R

from .books_source import story_outline

RETRY_AFTER = timedelta(days=1)  # a rewrite that was rejected is not tried again on every open

_client = None


def enabled() -> bool:
    provider = R.env("LLM_PROVIDER", default="groq").lower()
    return provider in R.PROVIDERS and bool(R.env(R.PROVIDERS[provider]["key"]))


def wanted(doc: dict) -> bool:
    """True if this saved summary should be polished now."""
    if not enabled() or doc.get("refined_summary") or not doc.get("summary") or doc.get("blurb_source"):
        return False
    failed = doc.get("refine_failed_at")
    if failed and failed.replace(tzinfo=failed.tzinfo or timezone.utc) > datetime.now(timezone.utc) - RETRY_AFTER:
        return False
    return True


def client():
    global _client
    if _client is None:
        _client = R.make_client()
    return _client


def blurb_from_gist(col, gist_body: str) -> tuple[str, str]:
    """(blurb, model): Groq writes the blurb from a detailed gist with blurb_prompt.txt. Raises when it cannot."""
    if R.refined_today(col) >= int(R.env("DAILY_LIMIT", default="50")):
        raise RuntimeError("the daily Groq limit is reached")
    c, model = client()
    return R.blurb_from_notes(gist_body, lambda system, user: R.chat(c, model, system, user)), model


def polish(col, doc: dict) -> dict:
    """Polishes `doc` (a summaries document) and stores the result in `col`. Returns the fields it set."""
    if R.refined_today(col) >= int(R.env("DAILY_LIMIT", default="50")):
        return {}
    c, model = client()
    now = datetime.now(timezone.utc)
    ask = lambda system, user: R.chat(c, model, system, user)
    try:
        if doc.get("summary_type") == "blurb":
            # written, not copy-edited: from the book's outline plus the quick notes, with blurb_prompt.txt
            header, body = R.split_header(doc["summary"])
            blurb = R.blurb_from_notes(R.blurb_notes(story_outline(doc.get("book_id", "")), body), ask)
            text = header.rstrip() + "\n\n## Blurb\n\n" + blurb + "\n"
        else:
            text = R.refine_text(doc["summary"], doc.get("summary_type", "gist"), ask)
        fields = {"refined_summary": text, "refined_model": model, "refined_at": now}
    except Exception as e:  # untrusted rewrite, rate limit or network: keep the original summary
        print(f"⚠️  Not polished ({type(e).__name__}: {e})", flush=True)
        fields = {"refine_failed_at": now, "refine_error": f"{type(e).__name__}: {e}"[:300]}
    col.update_one({"_id": doc["_id"]}, {"$set": fields})
    return fields
