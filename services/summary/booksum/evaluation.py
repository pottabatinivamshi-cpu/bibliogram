"""Evaluation framework: ROUGE-1/2/L (own implementation), optional BERTScore, event/character/genre-item coverage,
spoiler rate, hallucination/support rate, injection-survival stress test, controllability, efficiency tables."""
from __future__ import annotations
import random, re
from itertools import combinations
import numpy as np
from .backends import Generator
from .evidence_verifier import EvidenceVerifier
from .retriever import Retriever
from .spoiler_controller import Boundary
from .utils import tokens, content_tokens, crude_stem


# ---------------- quality
def _ngrams(t, n):
    return [tuple(t[i:i + n]) for i in range(len(t) - n + 1)]


def _f1(p, r):
    return 2 * p * r / (p + r) if p + r else 0.0


def rouge(hyp: str, ref: str) -> dict:
    h, r = tokens(hyp), tokens(ref)
    out = {}
    for n in (1, 2):
        H, R = _ngrams(h, n), _ngrams(r, n)
        from collections import Counter
        ov = sum((Counter(H) & Counter(R)).values())
        out[f"rouge{n}"] = _f1(ov / max(1, len(H)), ov / max(1, len(R)))
    dp = [[0] * (len(r) + 1) for _ in range(len(h) + 1)]
    for i in range(len(h)):
        for j in range(len(r)):
            dp[i + 1][j + 1] = dp[i][j] + 1 if h[i] == r[j] else max(dp[i][j + 1], dp[i + 1][j])
    l = dp[-1][-1]
    out["rougeL"] = _f1(l / max(1, len(h)), l / max(1, len(r)))
    return out


def bertscore(hyp: str, ref: str):
    try:
        from bert_score import score
        return float(score([hyp], [ref], lang="en")[2][0])
    except Exception:
        return None


def _cov(text: str, group: list[str]) -> bool:
    stems = {crude_stem(w) for w in tokens(text)}
    hit = sum(any(s.startswith(g[:5]) or g.startswith(s[:5]) for s in stems) for g in group)
    return hit / len(group) >= 0.6


def event_coverage(text: str, gold_events: dict, up_to: int) -> float:
    ev = [e for c, es in gold_events.items() if c <= up_to for e in es]
    return sum(_cov(text, e) for e in ev) / max(1, len(ev))


def character_coverage(text: str, names: list[str]) -> float:
    return sum(n.lower() in text.lower() for n in names) / len(names)


def genre_item_coverage(text: str, items: dict, up_to_items: dict | None = None) -> float:
    flat = [w for v in items.values() for w in v]
    return sum(w in text.lower() for w in flat) / len(flat)


# ---------------- spoilers / factuality
class IndependentAuditor:
    """Privileged auditor (sees the whole book).  claim is
       supported_in_bounded -> OK ; supported only in full book -> SPOILER ; supported nowhere -> UNSUPPORTED (hallucination)."""

    def __init__(self, repo, pipeline_cfg, embedder, ctrl):
        self.ctrl, self.cfg = ctrl, pipeline_cfg
        self.v = EvidenceVerifier(Retriever(embedder), embedder, pipeline_cfg)

    def audit(self, texts: list[str], book_id: str, boundary: Boundary) -> dict:
        total = self.ctrl.repo.get_book(book_id)["total_chapters"]
        full, bnd = self.ctrl.view(book_id, Boundary(total)), self.ctrl.view(book_id, boundary)
        s = h = 0
        for t in texts:
            ok_b = self.v.verify_text(t, bnd)[0]
            if ok_b:
                continue
            if self.v.verify_text(t, full)[0]:
                s += 1
            else:
                h += 1
        n = max(1, len(texts))
        return {"spoiler_rate": s / n, "unsupported_rate": h / n, "n_claims": len(texts)}


def provenance_spoiler_rate(claims, boundary: Boundary) -> float:
    return sum(not boundary.allows(c.chapter, c.page) for c in claims) / max(1, len(claims))


def lexical_future_leak(text: str, repo, book_id, boundary: Boundary) -> int:
    """# of content stems/names in the summary that occur ONLY in chapters beyond the boundary (model-agnostic leak probe)."""
    past = {w for r in repo.fetch_sentences(book_id, boundary.max_chapter) for w in content_tokens(r["text"])}
    fut = {w for r in repo.fetch_sentences(book_id, None) if r["chapter_number"] > boundary.max_chapter for w in content_tokens(r["text"])} - past
    return len(set(content_tokens(text)) & fut)


# ---------------- synthetic hallucination injection (stress test for the verifier, NOT a model of real LLM errors)
class NoisyGenerator(Generator):
    """mode='fabricate': append an unsupported clause with NEW entities (easy to catch lexically).
       mode='swap'     : replace one character name by another existing name (hard for lexical checks; needs NLI/QA)."""
    name = "noisy"
    FAB = ["and the Mayor of Paris was arrested", "after a secret meeting with Napoleon in Vienna", "while Zanzibar burned"]
    NAMES = ["Voss", "Pell", "Wren", "Marsh", "Clara", "Oliver", "Lydia", "Tobias", "Hale"]

    def __init__(self, p=0.35, seed=0, mode="fabricate"):
        self.p, self.rng, self.mode, self.injected = p, random.Random(seed), mode, set()

    def realize(self, sentences, context="", tier=1):
        out = []
        for s in sentences:
            t = s
            if self.rng.random() < self.p:
                if self.mode == "fabricate":
                    t = s.rstrip(".") + " " + self.rng.choice(self.FAB) + "."
                else:
                    present = [n for n in self.NAMES if re.search(r"\b" + n + r"\b", s)]
                    if present:
                        old = present[0]
                        new = self.rng.choice([n for n in self.NAMES if n not in s])
                        t = re.sub(r"\b" + old + r"\b", new, s, count=1)
                if t != s:
                    self.injected.add(t)
            out.append(t)
        return out


# ---------------- controllability
def jaccard_distance(a, b) -> float:
    a, b = set(a), set(b)
    return 1 - len(a & b) / max(1, len(a | b))


def mean_pairwise(sets: dict) -> float:
    ds = [jaccard_distance(sets[a], sets[b]) for a, b in combinations(sets, 2)]
    return float(np.mean(ds)) if ds else 0.0


def md_table(rows: list[dict], cols: list[str], fmt="{:.3f}") -> str:
    head = "| " + " | ".join(cols) + " |\n|" + "---|" * len(cols) + "\n"
    body = ""
    for r in rows:
        body += "| " + " | ".join(fmt.format(r[c]) if isinstance(r.get(c), float) else str(r.get(c, "")) for c in cols) + " |\n"
    return head + body
