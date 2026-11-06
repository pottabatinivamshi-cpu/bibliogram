"""Boundary-constrained, genre/intent/entity-aware retriever over page chunks.
score(q, c) = cos(q, c) + lam * sum_f g_f u_f mass_f(c) + mu * entity_overlap(q, c).
Candidates come from BoundedBookView.chunk_matrix(): out-of-boundary chunks are never loaded."""
from __future__ import annotations
import numpy as np
from .backends import Embedder
from .spoiler_controller import BoundedBookView


class Retriever:
    def __init__(self, embedder: Embedder, lam: float = 0.15, mu: float = 0.10):
        self.emb, self.lam, self.mu = embedder, lam, mu

    def search(self, view: BoundedBookView, query: str, k: int = 4, chapter: int | None = None,
               fweights: dict | None = None, focal: list[str] | None = None) -> list[dict]:
        chunks, M = view.chunk_matrix(chapter)
        if not chunks:
            return []
        q = self.emb.encode([query])[0]
        sims = M @ q
        scores = sims.copy()
        for i, c in enumerate(chunks):
            if fweights:
                scores[i] += self.lam * sum(fweights.get(f, 0) * v for f, v in c["func_mass"].items())
            if focal:
                scores[i] += self.mu * sum(f.split()[-1].lower() in c["text"].lower() for f in focal) / max(1, len(focal))
        idx = np.argsort(-scores)[:k]
        return [{**{kk: chunks[i][kk] for kk in ("chunk_id", "chapter_number", "page_number", "text")},
                 "score": float(scores[i]), "sim": float(sims[i])} for i in idx]
