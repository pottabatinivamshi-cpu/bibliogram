"""Baselines.  All use the SAME embedder/generator back-end and the SAME cost meter as the proposed system.
Importance = generic centrality (cosine to chunk centroid) + lead bias: no genre/intent/memory/density.
spoiler_mode: 'none' = whole book is the input (boundary only mentioned in a prompt -> cannot be enforced by an extractive
backend; with an LLM backend this is the "prompt-only spoiler instruction" baseline) | 'truncate' = hard input truncation."""
from __future__ import annotations
import math
from collections import defaultdict
import numpy as np
from .schema import Claim
from .utils import Meter, est_tokens


def _rows(repo, book_id, boundary, mode):
    mc = boundary.max_chapter if mode == "truncate" else None
    mp = boundary.max_page if mode == "truncate" else None
    return repo.fetch_sentences(book_id, mc, mp)


def _central(rows, emb, k):
    if not rows:
        return []
    V = emb.encode([r["text"] for r in rows])
    c = V.mean(0)
    sc = V @ c / (np.linalg.norm(c) + 1e-9) + np.linspace(0.05, 0, len(rows))
    keep = sorted(np.argsort(-sc)[:k].tolist())
    return [rows[i] for i in keep]


def _claim(r):
    return Claim(r["text"], r["sent_id"], r["chapter_number"], r["page_number"], r["idx"], 0.0, r["funcs"],
                 refs=[{"chapter": r["chapter_number"], "pages": [r["page_number"]] * 2, "sentence": r["text"], "how": "provenance"}])


def _words(rs):
    return " ".join(r["text"] for r in rs)


def baseline1_chunk_merge(repo, emb, book_id, boundary, target, mode="none", ratio=0.3, meter=None):
    meter = meter or Meter()
    rows = _rows(repo, book_id, boundary, mode)
    by_page = defaultdict(list)
    for r in rows:
        by_page[r["page_number"]].append(r)
    partial = []
    for p in sorted(by_page):
        rs = by_page[p]
        sel = _central(rs, emb, max(1, math.ceil(ratio * len(rs))))
        meter.add("generator", est_tokens(_words(rs)), est_tokens(_words(sel)))
        partial += sel
    final = _central(partial, emb, target)
    meter.add("generator", est_tokens(_words(partial)), est_tokens(_words(final)))
    return [_claim(r) for r in final], meter


def baseline2_hierarchical(repo, emb, book_id, boundary, target, mode="none", ratio=0.3, meter=None):
    meter = meter or Meter()
    rows = _rows(repo, book_id, boundary, mode)
    by_ch, chap_sums = defaultdict(list), []
    for r in rows:
        by_ch[r["chapter_number"]].append(r)
    for ch in sorted(by_ch):
        pg = defaultdict(list)
        for r in by_ch[ch]:
            pg[r["page_number"]].append(r)
        page_sums = []
        for p in sorted(pg):
            sel = _central(pg[p], emb, max(1, math.ceil(0.5 * len(pg[p]))))
            meter.add("generator", est_tokens(_words(pg[p])), est_tokens(_words(sel)))
            page_sums += sel
        cs = _central(page_sums, emb, max(1, math.ceil(ratio * len(by_ch[ch]))))
        meter.add("generator", est_tokens(_words(page_sums)), est_tokens(_words(cs)))
        chap_sums += cs
    final = _central(chap_sums, emb, target)
    meter.add("generator", est_tokens(_words(chap_sums)), est_tokens(_words(final)))
    return [_claim(r) for r in final], meter


def baseline3_rag(repo, emb, book_id, boundary, target, mode="none", k_chunks=6, meter=None):
    meter = meter or Meter()
    mc = boundary.max_chapter if mode == "truncate" else None
    mp = boundary.max_page if mode == "truncate" else None
    chunks = repo.fetch_chunks(book_id, mc, mp)
    M = np.stack([c["embedding"] for c in chunks])
    queries = ["summary of the main plot and key events", "the important characters and their relationships",
               "the climax, resolution and ending of the story"]
    got = {}
    for q in queries:
        s = M @ emb.encode([q])[0]
        for i in np.argsort(-s)[: max(2, k_chunks // len(queries))]:
            got[chunks[i]["chunk_id"]] = chunks[i]
    pages = sorted(c["page_number"] for c in got.values())
    rows = [r for r in repo.fetch_sentences(book_id, mc, mp) if r["page_number"] in pages]
    final = _central(rows, emb, target)
    meter.add("generator", est_tokens(" ".join(c["text"] for c in got.values())), est_tokens(_words(final)))
    return [_claim(r) for r in final], meter
