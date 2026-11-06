"""Genre/intent-conditioned salience + hierarchical (pyramid) selection.

S(s) = a*E(s) + b*w_c*C(s) + c*w_n*N(s) + d*R(s) + e*tanh( sum_f g_f(genre) * u_f(intent) * phi_f(s) ) + f*M(s)
  E event importance, C character relevance (Book-Memory centrality), N novelty (first-seen entities),
  R narrative role (opening / closing sentences), phi_f narrative-function scores,
  M main-idea score: cosine similarity of the sentence to the centroid of the passage (golden rule 1).
Genre and intent therefore change WHICH sentences enter the summary (information salience), not just the wording.

ensure_coverage() then checks the selection against the five summary questions (who / what / why / how / so-what)
and pulls in the best missing sentence for any question the passage can answer but the selection does not."""
from __future__ import annotations
import math
import numpy as np
from .config import PipelineConfig
from .profiles import GENRE_SALIENCE, INTENT_PROFILES, SECTION_TEMPLATES
from .schema import Unit, Claim
from .narrative_density import summary_budget

A, B, C_, D_, E_, F_ = 0.8, 0.5, 0.4, 0.3, 1.5, 0.6


class SalienceScorer:
    def __init__(self, genre: str, intent: str, memview, cfg: PipelineConfig, embedder=None):
        self.cfg = cfg
        self.emb = embedder if getattr(cfg, "use_main_idea", False) else None
        self.genre = genre if cfg.use_genre else "general"
        self.g = GENRE_SALIENCE.get(self.genre, GENRE_SALIENCE["general"])
        prof = INTENT_PROFILES.get(intent, INTENT_PROFILES["default"]) if cfg.use_intent else INTENT_PROFILES["default"]
        self.u, self.char_w, self.nov_w, self.budget_scale = prof["mult"], prof["char_w"], prof["novelty_w"], prof["budget"]
        self.mem = memview if cfg.use_memory else None

    def fweights(self) -> dict:
        return {f: self.g.get(f, 0.0) * self.u.get(f, 1.0) for f in set(self.g) | set(self.u)}

    def _main_idea(self, rows: list[dict]) -> np.ndarray:
        if self.emb is None or len(rows) < 3:
            return np.zeros(len(rows), dtype=np.float32)
        texts, B = [r["text"] for r in rows], 512
        # pass 1: centroid, accumulated batch by batch (memory stays O(batch), not O(chapter))
        c = None
        for i in range(0, len(texts), B):
            part = np.asarray(self.emb.encode(texts[i:i + B]), dtype=np.float32).sum(axis=0)
            c = part if c is None else c + part
        nc = float(np.linalg.norm(c))
        if nc == 0:
            return np.zeros(len(rows), dtype=np.float32)
        c = c / nc
        # pass 2: cosine of every sentence to the centroid
        sims = np.empty(len(texts), dtype=np.float32)
        for i in range(0, len(texts), B):
            V = np.asarray(self.emb.encode(texts[i:i + B]), dtype=np.float32)
            sims[i:i + B] = (V @ c) / (np.linalg.norm(V, axis=1) + 1e-9)
        sims = np.clip(sims, 0, 1)
        top = float(sims.max())
        return sims / top if top > 0 else sims      # relative: 1.0 = most central sentence of the passage

    def score_rows(self, rows: list[dict]) -> list[Unit]:
        n, fw, units = len(rows), self.fweights(), []
        M = self._main_idea(rows)
        for i, r in enumerate(rows):
            G = math.tanh(sum(fw.get(f, 0.0) * v for f, v in r["funcs"].items()))
            Cc = Nn = 0.0
            if self.mem is not None:
                Cc = min(1.0, sum(self.mem.centrality(e[0]) for e in dict.fromkeys(map(tuple, ((x[0], x[1]) for x in r["entities"]))) if e[1] == "person"))
                ne = list(dict.fromkeys(x[0] for x in r["entities"]))
                Nn = sum(self.mem.first_seen(nm) == r["chapter_number"] for nm in ne) / len(ne) if ne else 0.0
            R = 0.3 if i == 0 else (0.5 if i == n - 1 else (0.25 if i == n - 2 else 0.0))
            s = A * r["event_score"] + B * self.char_w * Cc + C_ * self.nov_w * Nn + D_ * R + E_ * G + F_ * float(M[i])
            u = Unit(r["sent_id"], r["chapter_number"], r["page_number"], r["idx"], r["text"], round(s, 4),
                     r["entities"], r["funcs"])
            u.main = float(M[i])
            units.append(u)
        return units


# ---------------------------------------------------------------------------------------------------------------
# Five-question coverage (who / what / why / how / so-what)
# ---------------------------------------------------------------------------------------------------------------

_WHY = {"cause", "argument", "suspect"}
_HOW = {"mechanism", "turning", "conflict", "evidence", "example", "chronology", "clue"}
_SOWHAT = {"conclusion", "consequence", "revelation", "death", "finding", "recommendation"}


def question_slots(u: Unit) -> set:
    f = {k for k, v in (u.funcs or {}).items() if v > 0}
    slots = set()
    if any(e[1] == "person" for e in (u.entities or [])) or "person_role" in f:
        slots.add("who")
    if f & _WHY:
        slots.add("why")
    if f & _HOW:
        slots.add("how")
    if f & _SOWHAT:
        slots.add("so_what")
    if getattr(u, "main", 0.0) >= 0.75 or "concept" in f or "definition" in f:
        slots.add("what")
    return slots


def ensure_coverage(sel: list[Unit], pool: list[Unit], max_extra: int = 2) -> list[Unit]:
    """Add the strongest pool sentence for each question the selection leaves unanswered (at most max_extra)."""
    if not pool:
        return sel
    have = set().union(*(question_slots(u) for u in sel)) if sel else set()
    ids = {u.sent_id for u in sel}
    out, added = list(sel), 0
    for slot in ("what", "who", "why", "how", "so_what"):
        if slot in have or added >= max_extra:
            continue
        cands = [u for u in pool if u.sent_id not in ids and slot in question_slots(u)]
        if not cands:
            continue
        best = max(cands, key=lambda u: u.score)
        out.append(best)
        ids.add(best.sent_id)
        have |= question_slots(best)
        added += 1
    return sorted(out, key=lambda u: (u.chapter, u.idx))


def mmr_select(units: list[Unit], k: int, embedder, lam: float = 0.5) -> list[Unit]:
    """Select diverse high-salience units using MMR.

    This keeps the original MMR objective but vectorizes the expensive
    similarity calculation. The previous implementation performed a Python
    loop over every candidate for every selected sentence, which becomes
    extremely slow for a full novel.
    """
    if not units or k <= 0:
        return []
    if k >= len(units):
        return sorted(units, key=lambda u: (u.chapter, u.idx))

    V = np.asarray(embedder.encode([u.text for u in units]), dtype=np.float32)
    scores = np.asarray([u.score for u in units], dtype=np.float32)

    # Same greedy MMR objective as before:
    # score(i) - lam * max_j(sim(i,j)).
    cand = np.arange(len(units), dtype=np.int32)
    chosen: list[int] = []

    # Maintain the maximum redundancy against any already-selected item.
    max_red = np.zeros(len(units), dtype=np.float32)

    for _ in range(min(k, len(cand))):
        if chosen:
            # Compute similarities for all remaining candidates against the
            # newly selected item in one NumPy operation.
            last = chosen[-1]
            sims = V[cand] @ V[last]
            max_red[cand] = np.maximum(max_red[cand], sims)

        values = scores[cand] - lam * max_red[cand]
        pos = int(np.argmax(values))
        best_idx = int(cand[pos])
        chosen.append(best_idx)
        cand = np.delete(cand, pos)

    return sorted((units[i] for i in chosen), key=lambda u: (u.chapter, u.idx))


def page_retention(units: list[Unit], frac: float = 0.5, min_keep: int = 2) -> list[Unit]:
    """Page-level 'retained' buffer: the lossless-ish interface between pyramid levels (top-m by salience, m>=min_keep)."""
    m = min(len(units), max(min_keep, math.ceil(frac * len(units))))
    return sorted(sorted(units, key=lambda u: -u.score)[:m], key=lambda u: u.idx)


def to_claim(u: Unit, tier: int) -> Claim:
    return Claim(u.text, u.sent_id, u.chapter, u.page, u.idx, u.score, u.funcs, tier)


def compose(children: list[tuple[list[Claim], float]], ratio: float, use_density: bool, min_total: int = 3) -> list[Claim]:
    """Higher-level summary from lower-level claims. children = [(claims_of_child, density)].
    Quota_c  ~  (0.3 + D_c) * sqrt(|claims_c|)  (density-weighted, largest-remainder), selection by ORIGINAL sentence salience
    (scores are inherited, never re-estimated from compressed text => no compounding information loss)."""
    children = [(c, d) for c, d in children if c]
    if not children:
        return []
    total = sum(len(c) for c, _ in children)
    T = min(total, max(min_total, int(round(ratio * total))))
    w = np.array([((0.3 + d) if use_density else 1.0) * math.sqrt(len(c)) for c, d in children])
    raw = T * w / w.sum()
    q = np.floor(raw).astype(int)
    for i in np.argsort(-(raw - q))[: T - q.sum()]:
        q[i] += 1
    q = np.minimum(q, [len(c) for c, _ in children])
    if T >= len(children):
        q = np.maximum(q, 1)
    out = []
    for (cl, _), k in zip(children, q):
        out += sorted(cl, key=lambda x: -x.score)[:k]
    return sorted(out, key=lambda x: (x.chapter, x.idx))


def assign_sections(claims: list[Claim], genre: str, g: dict) -> dict:
    out: dict[str, list[str]] = {}
    for c in claims:
        best, lab = 0.0, None
        for label, fs in SECTION_TEMPLATES.get(genre, SECTION_TEMPLATES["general"]):
            v = max((g.get(f, 0) * c.funcs.get(f, 0) for f in fs), default=0)
            if v > best:
                best, lab = v, label
        out.setdefault(lab or "Other developments", []).append(c.text)
    order = [l for l, _ in SECTION_TEMPLATES.get(genre, SECTION_TEMPLATES["general"])] + ["Other developments"]
    return {l: out[l] for l in order if l in out}


def character_cards(memview, k: int = 4) -> list[dict]:
    cards = []
    for name in sorted(memview.characters(), key=lambda n: -memview.centrality(n))[:k]:
        rel = []
        for e in memview.mem.graph.edges.values():
            if name in (e["a"], e["b"]):
                other = e["b"] if e["a"] == name else e["a"]
                h = memview.mem.graph.current_relation(name, other, memview.k)
                if h:
                    rel.append(f"{other}: {h['type']} (ch.{h['chapter']})")
        cards.append({"name": name, "role": memview.role(name), "first_seen": memview.first_seen(name),
                      "status": (memview.status(name) or {}).get("value", "alive/unknown"), "relations": rel[:4]})
    return cards
