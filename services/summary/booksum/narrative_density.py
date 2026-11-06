"""Narrative density D in [0,1] and adaptive budgets.
D = sum_j w_j * sat(x_j; k_j)  with x_j in {event rate, revelation/turning rate, conflict rate, new-entity rate,
semantic change, relationship-change rate, genre-salient mass}.  sat(x;k)=x/(x+k) is a *fixed* saturating transform: no
book-level normalisation, so D(chapter i) never depends on later chapters (spoiler-safe and streaming-friendly)."""
from __future__ import annotations
import numpy as np

W = dict(event=0.22, turn=0.18, conflict=0.12, new_ent=0.14, sem=0.14, rel=0.08, genre=0.12)
K = dict(event=0.25, turn=0.15, conflict=0.15, new_ent=0.30, sem=0.35, rel=0.10, genre=0.35)


def sat(x, k):
    return x / (x + k) if x > 0 else 0.0


class DensityEstimator:
    def __init__(self, genre_weights: dict | None = None):
        self.g = genre_weights or {}

    def components(self, rows: list[dict], n_new_entities: int, sem_change: float | None) -> dict:
        n = max(1, len(rows))
        f = lambda r, *names: any(r["funcs"].get(x, 0) > 0 for x in names)
        x = dict(
            event=sum(r["event_score"] >= 0.35 for r in rows) / n,
            turn=sum(f(r, "revelation", "turning") for r in rows) / n,
            conflict=sum(f(r, "conflict", "threat", "death") for r in rows) / n,
            new_ent=n_new_entities / n,
            sem=0.5 if sem_change is None else sem_change,
            rel=sum(f(r, "relationship") for r in rows) / n,
            genre=float(np.mean([sum(self.g.get(k, 0.5) * v for k, v in r["funcs"].items()) for r in rows])) if rows else 0.0,
        )
        return {k: sat(v, K[k]) for k, v in x.items()}

    def density(self, rows, n_new_entities=0, sem_change=None) -> float:
        c = self.components(rows, n_new_entities, sem_change)
        return float(sum(W[k] * c[k] for k in W) / sum(W.values()))


def semantic_change(chapter_vec: np.ndarray, prior_centroid: np.ndarray | None) -> float | None:
    if prior_centroid is None or not np.linalg.norm(prior_centroid):
        return None
    c = prior_centroid / np.linalg.norm(prior_centroid)
    v = chapter_vec / (np.linalg.norm(chapter_vec) + 1e-9)
    return float(1 - c @ v)


def summary_budget(n_sentences: int, density: float, base_ratio: float, scale: float, use_density: bool, min_s=1) -> int:
    """b = max(min, round(r * n * (0.5 + 1.5 D)))  -- low-density chapters get ~0.5x, high-density up to 2x of the base budget."""
    factor = (0.5 + 1.5 * density) if use_density else 1.0
    return max(min_s, int(round(base_ratio * scale * n_sentences * factor)))


def tier(density: float, thresholds=(0.30, 0.50)) -> int:
    return 0 if density < thresholds[0] else (1 if density < thresholds[1] else 2)
