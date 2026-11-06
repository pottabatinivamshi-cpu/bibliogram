"""Bibliogram summary service.

    GET  /health
    GET  /summaries/{book_id}                 saved summaries (optional ?type=gist&upTo=5)
    POST /summaries/{book_id}/jobs            start a summary; returns the saved one at once if it exists
    GET  /jobs/{job_id}                       job status + result

When GROQ_API_KEY is set, every summary is also polished into readable prose (app/refine.py) and returned as
refined_summary next to the original summary.

Run from services/summary:  python -m uvicorn app.main:app --port 8001
"""
import threading
import time
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from types import SimpleNamespace
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from pymongo import MongoClient

# settings first: it loads .env, and HF_HOME (where model weights go) must be set before transformers loads
from . import settings
from .books_source import get_book_doc, load_book
from . import refine

from booksum.backends import OLLAMA_DEFAULT_MODEL, OLLAMA_HOST, ExtractiveGenerator  # noqa: E402
from run_pdf import make_generator  # noqa: E402
from run_txt import mongo_document, summarize_book  # noqa: E402
from booksum.database import SQLiteRepository  # noqa: E402

app = FastAPI(title="Bibliogram Summary Service")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

summaries = MongoClient(settings.SUMMARY_MONGO_URI)[settings.SUMMARY_DB][settings.SUMMARY_COLLECTION]
summaries.create_index([("book_id", 1), ("summary_type", 1), ("spoiler_free_up_to", 1)], unique=True)

# Summarising a whole book with a local LLM is slow and uses all the RAM/GPU, so jobs run one at a time.
executor = ThreadPoolExecutor(max_workers=1)
polisher = ThreadPoolExecutor(max_workers=2)  # cloud polishing (Groq): quick, not GPU-bound
jobs: dict[str, dict] = {}
generators: dict[str, object] = {}
gen_lock = threading.Lock()

SummaryType = Literal["gist", "blurb", "chapter", "page"]


class JobRequest(BaseModel):
    type: SummaryType = "gist"
    upTo: int | None = None          # spoiler-free: only chapters 1..upTo are read
    model: str | None = None         # "none" = fast extractive; default SUMMARY_MODEL
    force: bool = False              # redo even if a saved summary exists


def public(doc: dict) -> dict:
    doc = dict(doc)
    doc["_id"] = str(doc["_id"])
    for k, v in doc.items():
        if isinstance(v, datetime):
            doc[k] = v.isoformat()
    return doc


def generator_for(model: str):
    with gen_lock:
        if model not in generators:
            generators[model] = ExtractiveGenerator() if model == "none" else make_generator(SimpleNamespace(
                engine="auto", model=model, ollama_model=OLLAMA_DEFAULT_MODEL, ollama_host=OLLAMA_HOST,
                ctx=8192, four_bit=False))
        return generators[model]


def run_job(job: dict, book_id: str, req: JobRequest):
    job["status"] = "running"
    t0 = time.time()
    try:
        book = load_book(book_id)
        gen = generator_for(req.model or settings.SUMMARY_MODEL)
        args = SimpleNamespace(title=None, author="", genre=book.pop("genre_hint", ""), intent="default", up_to=req.upTo,
                               page_words=None, thorough=False, debug=False)
        res = summarize_book(None, req.type, args, gen, SQLiteRepository(":memory:"), book)
        doc = mongo_document(res, req.type, gen)
        key = {"book_id": book_id, "summary_type": req.type, "spoiler_free_up_to": res["up_to"]}
        summaries.replace_one(key, doc, upsert=True)
        saved = summaries.find_one(key)
        if refine.wanted(saved):
            job["step"] = "polishing"
            refine.polish(summaries, saved)
        job.update(status="done", seconds=round(time.time() - t0, 1), result=public(summaries.find_one(key)))
    except Exception as e:
        traceback.print_exc()
        job.update(status="failed", error=f"{type(e).__name__}: {e}")


def run_polish(job: dict, doc_id):
    """Polishes a summary saved before Groq was set up (or whose last try failed a day ago)."""
    job["status"] = "running"
    job["step"] = "polishing"
    try:
        refine.polish(summaries, summaries.find_one({"_id": doc_id}))
    finally:
        job.update(status="done", result=public(summaries.find_one({"_id": doc_id})))


@app.get("/health")
def health():
    return {"status": "ok", "queued": sum(j["status"] in ("queued", "running") for j in jobs.values())}


@app.get("/summaries/{book_id}")
def list_summaries(book_id: str, type: SummaryType | None = None, upTo: int | None = None):
    query = {"book_id": book_id}
    if type:
        query["summary_type"] = type
        query["spoiler_free_up_to"] = upTo
    return [public(d) for d in summaries.find(query, {"sections": 0, "stats": 0})]


@app.post("/summaries/{book_id}/jobs", status_code=202)
def start_job(book_id: str, req: JobRequest):
    book = get_book_doc(book_id)
    if book is None:
        raise HTTPException(404, f"no book {book_id}")
    if (book.get("text") or {}).get("status") != "ready":
        raise HTTPException(409, f"text for {book_id} is not downloaded yet")
    if not req.force:
        saved = summaries.find_one({"book_id": book_id, "summary_type": req.type, "spoiler_free_up_to": req.upTo})
        if saved and refine.wanted(saved):
            # seconds, on its own worker so it never waits behind a long summary
            job_id = uuid.uuid4().hex[:12]
            jobs[job_id] = {"jobId": job_id, "bookId": book_id, "type": req.type, "upTo": req.upTo, "status": "queued"}
            polisher.submit(run_polish, jobs[job_id], saved["_id"])
            return jobs[job_id]
        if saved:
            return {"jobId": None, "status": "done", "cached": True, "result": public(saved)}
    job_id = uuid.uuid4().hex[:12]
    jobs[job_id] = {"jobId": job_id, "bookId": book_id, "type": req.type, "upTo": req.upTo, "status": "queued"}
    executor.submit(run_job, jobs[job_id], book_id, req)
    return jobs[job_id]


@app.get("/jobs/{job_id}")
def get_job(job_id: str):
    if job_id not in jobs:
        raise HTTPException(404, "unknown job (jobs are kept in memory until the service restarts)")
    return jobs[job_id]
