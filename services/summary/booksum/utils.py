from __future__ import annotations
import re, time, tracemalloc
from collections import defaultdict

STOPWORDS = set("""a an the and or but if of to in on at by for with from as is are was were be been being it its he she
they them his her their him you i we us this that these those not no so than then there here what which who whom whose when
where why how do did does done have has had will would can could should may might must into over after before about up down
out off again once only own same too very just also while during because until against between through under more most other
some such nor both each few any said""".split())

_ABBR = ["Dr", "Mr", "Mrs", "Ms", "St", "Prof", "Capt", "Col", "Gen", "Lt", "Sgt"]
_SENT_SPLIT = re.compile(r'(?<=[.!?])["”’\']?\s+(?=["“‘\']?[A-Z])')
_WORD = re.compile(r"[a-z][a-z'\-]+")


def split_sentences(text: str) -> list[str]:
    text = re.sub(r"\s+", " ", text.strip())
    for a in _ABBR:
        text = text.replace(a + ". ", a + "<DOT> ")
    parts = _SENT_SPLIT.split(text)
    return [p.replace("<DOT>", ".").strip() for p in parts if p.strip()]


def crude_stem(w: str) -> str:
    for suf in ("ingly", "edly", "ing", "ed", "es", "ly", "s"):
        if w.endswith(suf) and len(w) - len(suf) >= 3:
            return w[: -len(suf)]
    return w


def tokens(text: str) -> list[str]:
    return _WORD.findall(text.lower())


def content_tokens(text: str) -> list[str]:
    return [crude_stem(w) for w in tokens(text) if w not in STOPWORDS and len(w) > 2]


def est_tokens(text: str) -> int:
    """Cheap LLM-token proxy (~1.3 tokens / word)."""
    return int(len(text.split()) * 1.3) + 1


class Meter:
    """Counts model calls and tokens: the cost proxy used in all efficiency experiments."""

    def __init__(self):
        self.c = defaultdict(float)

    def add(self, kind: str, tokens_in: int = 0, tokens_out: int = 0):
        self.c[f"{kind}_calls"] += 1
        self.c[f"{kind}_tokens_in"] += tokens_in
        self.c[f"{kind}_tokens_out"] += tokens_out

    @property
    def llm_tokens(self) -> int:
        return int(sum(v for k, v in self.c.items() if k.startswith(("generator", "verifier_nli")) and "tokens" in k))

    @property
    def llm_calls(self) -> int:
        return int(self.c["generator_calls"] + self.c["verifier_nli_calls"])

    def as_dict(self) -> dict:
        d = {k: int(v) for k, v in self.c.items()}
        d["llm_tokens"], d["llm_calls"] = self.llm_tokens, self.llm_calls
        return d


class Profiler:
    """Wall-clock; peak Python heap only if mem=True (tracemalloc slows execution, so latency is measured without it)."""

    def __init__(self, mem: bool = False):
        self.mem = mem
        self.peak_mb = 0.0

    def __enter__(self):
        if self.mem:
            tracemalloc.start()
        self.t0 = time.perf_counter()
        return self

    def __exit__(self, *a):
        self.latency_s = time.perf_counter() - self.t0
        if self.mem:
            _, peak = tracemalloc.get_traced_memory()
            self.peak_mb = peak / 1e6
            tracemalloc.stop()
