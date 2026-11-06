"""Reproducible experiment harness: baselines, ablations, spoiler sweep, controllability, adaptive budgets, caching, delta.
NOTE: with the bundled single demo book and extractive Version-A back-end these numbers validate the *harness and mechanisms*
(spoiler rate = 0 by construction, token savings from adaptive tiers).  Quality claims for a paper require real corpora
(BookSum / NarrativeQA / custom set), an abstractive back-end and human evaluation -- see README."""
from __future__ import annotations
import argparse, json, os, statistics
from dataclasses import replace
from booksum.baselines import baseline1_chunk_merge, baseline2_hierarchical, baseline3_rag
from booksum.config import PipelineConfig
from booksum.database import SQLiteRepository
from booksum.evaluation import (rouge, event_coverage, character_coverage, genre_item_coverage, IndependentAuditor, NoisyGenerator,
                                mean_pairwise, md_table, lexical_future_leak)
from booksum.pipeline import BookSummarizationPipeline
from booksum.sample_data import *
from booksum.schema import SummaryRequest
from booksum.spoiler_controller import Boundary
from booksum.utils import Meter, Profiler

BID = SAMPLE_META["book_id"]


def build(cfg=None, generator=None, repo=None):
    repo = repo or SQLiteRepository()
    p = BookSummarizationPipeline(repo, cfg or PipelineConfig(), generator=generator)
    p.ingest(SAMPLE_META, SAMPLE_TEXT)
    return p


def variant(full, cfg, generator=None):
    """New pipeline over the SAME ingested book (no re-ingestion -> identical sentence/chunk ids)."""
    return BookSummarizationPipeline(full.repo, cfg, generator=generator)


def measure(fn, reps=3, reset=None):
    """Median cold-cache latency (no tracemalloc) + one separate memory-profiled run; returns FIRST result (real token counts)."""
    lat, first = [], None
    for i in range(reps):
        if reset:
            reset()
        with Profiler() as pr:
            out = fn()
        first = out if i == 0 else first
        lat.append(pr.latency_s)
    if reset:
        reset()
    with Profiler(mem=True) as pm:
        fn()
    return first, statistics.median(lat), pm.peak_mb


def score(text, claims, k, aud, boundary):
    r = rouge(text, GOLD_SUMMARIES[k])
    a = aud.audit([c.text for c in claims], BID, boundary)
    return dict(R1=r["rouge1"], R2=r["rouge2"], RL=r["rougeL"], event_cov=event_coverage(text, GOLD_EVENTS, k),
                char_cov=character_coverage(text, GOLD_CHARACTERS), genre_cov=genre_item_coverage(text, GOLD_GENRE_ITEMS),
                spoiler=a["spoiler_rate"], unsupported=a["unsupported_rate"], n_claims=len(claims),
                leak_terms=lexical_future_leak(text, aud.ctrl.repo, BID, boundary))


def run_proposed(p, k, **kw):
    req = SummaryRequest(BID, "book", current_chapter=k, **kw)
    res, lat, mem = measure(lambda: p.summarize(req), reset=p._nodes.clear)
    return res, lat, mem


def main(out_dir="results"):
    os.makedirs(out_dir, exist_ok=True)
    full = build()
    aud = IndependentAuditor(full.repo, full.cfg, full.emb, full.ctrl)
    md = []
    # ---- Table 1: main comparison (boundary = chapter 5) and 8
    for k in (5, 8):
        bnd = Boundary(k)
        res, lat, mem = run_proposed(full, k)
        T = len(res.claims)
        rows = []
        rows.append({"system": "Proposed", **score(res.text, res.claims, k, aud, bnd), "llm_tokens": res.cost["llm_tokens"],
                     "llm_calls": res.cost["llm_calls"], "latency_ms": lat * 1e3, "peak_MB": mem})
        for name, fn in (("B1 chunk-merge", baseline1_chunk_merge), ("B2 hierarchical", baseline2_hierarchical), ("B3 RAG", baseline3_rag)):
            for mode in ("none", "truncate"):
                (cl, m), lat_b, mem_b = measure(lambda: fn(full.repo, full.emb, BID, bnd, T, mode, meter=Meter()))
                text = " ".join(c.text for c in cl)
                rows.append({"system": f"{name} [{mode}]", **score(text, cl, k, aud, bnd), "llm_tokens": m.llm_tokens,
                             "llm_calls": m.llm_calls, "latency_ms": lat_b * 1e3, "peak_MB": mem_b})
        cols = ["system", "R1", "R2", "RL", "event_cov", "char_cov", "genre_cov", "spoiler", "unsupported", "leak_terms", "n_claims", "llm_tokens", "llm_calls", "latency_ms", "peak_MB"]
        md.append(f"### Table 1 -- main comparison, reader at chapter {k} (length-matched to {T} claims)\n" + md_table(rows, cols))
    # ---- Table 2: ablation (boundary 5)
    bnd = Boundary(5)
    base_cfg = PipelineConfig()
    variants = {"Full system": base_cfg, "A  - genre-aware salience": replace(base_cfg, use_genre=False),
                "B  - spoiler controller": replace(base_cfg, use_spoiler=False), "C  - Book Memory": replace(base_cfg, use_memory=False),
                "D  - adaptive computation": replace(base_cfg, use_adaptive=False), "E  - evidence verification": replace(base_cfg, use_evidence=False),
                "F  - narrative density": replace(base_cfg, use_density=False), "G  - intent conditioning": replace(base_cfg, use_intent=False)}
    abl, ref = [], None
    for name, cfg in variants.items():
        p = variant(full, cfg)
        res, lat, mem = run_proposed(p, 5, intent="clue")
        sc = score(res.text, res.claims, 5, aud, bnd)
        row = {"variant": name, "RL": sc["RL"], "event_cov": sc["event_cov"], "genre_cov": sc["genre_cov"], "spoiler": sc["spoiler"], "leak_terms": sc["leak_terms"],
               "llm_tokens": res.cost["llm_tokens"], "latency_ms": lat * 1e3, "n_claims": sc["n_claims"], "issues": len(res.issues)}
        ref = ref or row
        row.update(dRL=row["RL"] - ref["RL"], d_tokens=row["llm_tokens"] - ref["llm_tokens"], d_latency=row["latency_ms"] - ref["latency_ms"])
        abl.append(row)
    md.append("### Table 2 -- ablation (reader at chapter 5, intent=clue)\n" + md_table(abl, ["variant", "RL", "dRL", "event_cov", "genre_cov", "spoiler", "leak_terms", "llm_tokens", "d_tokens", "latency_ms", "d_latency", "n_claims", "issues"]))
    # ---- Table 3: evidence verification stress test (two synthetic injection types)
    rows = []
    for mode in ("fabricate", "swap"):
        for use_ev in (False, True):
            ng = NoisyGenerator(p=0.5, seed=1, mode=mode)
            p = variant(full, replace(base_cfg, use_evidence=use_ev, use_adaptive=False), generator=ng)
            res = p.summarize(SummaryRequest(BID, "book", current_chapter=5))
            surv = sum(c.text in ng.injected for c in res.claims)
            rows.append({"injection": mode, "verification": use_ev, "injected": len(ng.injected), "injected_surviving": surv,
                         "survival_rate": surv / max(1, len(ng.injected)), "claims_reverted": res.cost.get("claims_reverted", 0),
                         "claims_removed": res.cost.get("claims_removed", 0), "final_claims": len(res.claims)})
    md.append("### Table 3 -- synthetic hallucination-injection stress test (lexical verifier only, no NLI)\n" + md_table(rows, ["injection", "verification", "injected", "injected_surviving", "survival_rate", "claims_reverted", "claims_removed", "final_claims"]))
    # ---- Table 4: spoiler sweep
    rows = []
    for k in range(2, 8):
        b = Boundary(k)
        res, _, _ = run_proposed(full, k)
        nospoil = variant(full, replace(base_cfg, use_spoiler=False))
        r2 = nospoil.summarize(SummaryRequest(BID, "book", current_chapter=k))
        cl1, _ = baseline1_chunk_merge(full.repo, full.emb, BID, b, len(res.claims), "none", meter=Meter())
        cl3, _ = baseline3_rag(full.repo, full.emb, BID, b, len(res.claims), "none", meter=Meter())
        rows.append({"boundary": k,
                     "proposed": aud.audit([c.text for c in res.claims], BID, b)["spoiler_rate"],
                     "proposed_no_controller": aud.audit([c.text for c in r2.claims], BID, b)["spoiler_rate"],
                     "B1_full_input": aud.audit([c.text for c in cl1], BID, b)["spoiler_rate"],
                     "B3_full_index": aud.audit([c.text for c in cl3], BID, b)["spoiler_rate"]})
    md.append("### Table 4 -- spoiler rate (independent auditor) vs reading position\n" + md_table(rows, ["boundary", "proposed", "proposed_no_controller", "B1_full_input", "B3_full_index"]))
    # ---- Table 5: controllability (mean pairwise Jaccard distance of selected sentence sets; 0 = identical)
    sets = {}
    for g in ("mystery", "romance", "fantasy", "historical", "thriller"):
        sets[g] = [c.sent_id for c in full.summarize(SummaryRequest(BID, "book", current_chapter=8, genre_override=g)).claims]
    gen_d = mean_pairwise(sets)
    sets = {i: [c.sent_id for c in full.summarize(SummaryRequest(BID, "book", current_chapter=8, intent=i)).claims] for i in ("quick_recap", "plot", "character", "clue", "theme", "study", "analytical")}
    int_d = mean_pairwise(sets)
    outs = {k: full.summarize(SummaryRequest(BID, "book", current_chapter=k)).claims for k in (2, 3, 4, 5, 6, 7, 8)}
    compliance = sum(all(c.chapter <= k for c in cl) for k, cl in outs.items()) / len(outs)
    pos_d = mean_pairwise({k: [c.sent_id for c in cl] for k, cl in outs.items()})
    sets = {l: [c.sent_id for c in full.summarize(SummaryRequest(BID, l, target=t, current_chapter=8)).claims] for l, t in (("chapter", 5), ("part", 1), ("book", None))}
    lvl_d = mean_pairwise(sets)
    md.append("### Table 5 -- controllability (mean pairwise Jaccard distance between selected-claim sets; baselines = 0 by construction)\n" +
              md_table([{"factor": "genre", "dist": gen_d}, {"factor": "intent", "dist": int_d}, {"factor": "reading position (expected high)", "dist": pos_d}, {"factor": "boundary compliance (must be 1.0)", "dist": compliance}, {"factor": "resolution", "dist": lvl_d}], ["factor", "dist"]))
    # ---- Table 6: narrative-density budgets
    res = full.summarize(SummaryRequest(BID, "book", current_chapter=8))
    st = res.stats
    rows = [{"chapter": c, "sentences": st["chapter_sentences"][c], "density": st["densities"][c], "tier": st["tiers"][c], "adaptive_budget": st["budgets"][c],
             "fixed_budget": max(1, round(0.30 * st["chapter_sentences"][c]))} for c in sorted(st["tiers"])]
    md.append("### Table 6 -- narrative density -> adaptive summary budget and compute tier\n" + md_table(rows, ["chapter", "sentences", "density", "tier", "adaptive_budget", "fixed_budget"]))
    # ---- Table 7: hierarchical reuse / caching
    p = build()
    seq, rows = [("chapter 5", SummaryRequest(BID, "chapter", 5, current_chapter=5)), ("part 1", SummaryRequest(BID, "part", 1, current_chapter=5)),
                 ("book @5", SummaryRequest(BID, "book", current_chapter=5)), ("book @5 (again)", SummaryRequest(BID, "book", current_chapter=5))], []
    for name, rq in seq:
        r = p.summarize(rq)
        rows.append({"request": name, "llm_calls": r.cost["llm_calls"], "llm_tokens": r.cost["llm_tokens"], "node_cache_hits": r.cost.get("node_cache_hits", 0)})
    md.append("### Table 7 -- hierarchical reuse: later requests reuse chapter nodes\n" + md_table(rows, ["request", "llm_calls", "llm_tokens", "node_cache_hits"]))
    # ---- Delta demo
    p = build()
    p.summarize(SummaryRequest(BID, "book", current_chapter=3, user_id="u1", update_reader_state=True))
    d = p.summarize(SummaryRequest(BID, "delta", current_chapter=5, user_id="u1", update_reader_state=True))
    md.append("### Delta demo -- 'what happened since chapter 3?' (reader now at chapter 5)\n```\n" + d.text + "\n```\n")
    txt = "\n".join(md)
    open(os.path.join(out_dir, "experiment_results.md"), "w").write(txt)
    print(txt)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="results")
    main(ap.parse_args().out)
