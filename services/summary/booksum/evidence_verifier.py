"""Evidence retrieval + claim verification.  Provenance-INDEPENDENT: each claim is re-grounded by retrieving from the
boundary-bounded index, so it also works for abstractive (LLM) claims whose provenance pointer may be wrong.
support(claim) = max over evidence windows (1-2 adjacent sentences) of 0.7*containment + 0.3*cosine, plus an entity check
(every proper name / number in the claim must occur in retrieved evidence).  Optional NLI entailment (Version B)."""
from __future__ import annotations
import re
import numpy as np
from .backends import Embedder
from .config import PipelineConfig
from .retriever import Retriever
from .schema import Claim
from .spoiler_controller import BoundedBookView
from .utils import split_sentences, content_tokens, est_tokens

_CAP = re.compile(r"(?<!^)(?<![.!?]\s)\b[A-Z][a-z]+\b|\b\d{3,4}\b")


class NLIVerifier:  # Version B (needs transformers + weights)
    def __init__(self, model="cross-encoder/nli-deberta-v3-small"):
        from transformers import pipeline
        self.p = pipeline("text-classification", model=model, top_k=None)

    def entail(self, premise: str, hypothesis: str) -> float:
        out = self.p({"text": premise, "text_pair": hypothesis})
        out = out[0] if isinstance(out[0], list) else out
        return next((o["score"] for o in out if o["label"].lower().startswith("entail")), 0.0)


class EvidenceVerifier:
    def __init__(self, retriever: Retriever, embedder: Embedder, cfg: PipelineConfig, nli: NLIVerifier | None = None):
        self.r, self.emb, self.cfg, self.nli = retriever, embedder, cfg, nli

    def _windows(self, hits):
        wins = []
        for h in hits:
            ss = split_sentences(h["text"])
            for i in range(len(ss)):
                for L in (1, 2):
                    if i + L <= len(ss):
                        wins.append((" ".join(ss[i:i + L]), h))
        return wins

    def verify_text(self, text: str, view: BoundedBookView, meter=None, use_nli=False, fweights=None) -> tuple[bool, float, list]:
        hits = self.r.search(view, text, k=self.cfg.top_k_retrieval, fweights=None)
        if not hits:
            return False, 0.0, []
        wins = self._windows(hits)
        ct = set(content_tokens(text))
        if not ct:
            return True, 1.0, []
        V = self.emb.encode([w for w, _ in wins] + [text])
        sims = V[:-1] @ V[-1]
        best, bi, bcont = -1.0, 0, 0.0
        for i, (w, _) in enumerate(wins):
            cont = len(ct & set(content_tokens(w))) / len(ct)
            sc = 0.7 * cont + 0.3 * float(sims[i])
            if sc > best:
                best, bi, bcont = sc, i, cont
        evidence_text = " ".join(h["text"] for h in hits).lower()
        names = {m.group(0).lower() for m in _CAP.finditer(text)}
        ents_ok = all(n in evidence_text for n in names)
        ok = bcont >= self.cfg.verify_threshold and ents_ok
        w, h = wins[bi]
        if use_nli and self.nli and ok:
            if meter:
                meter.add("verifier_nli", est_tokens(w + text), 1)
            ok = self.nli.entail(w, text) >= 0.5
        if meter:
            meter.add("verifier_lex")
        ref = {"chapter": h["chapter_number"], "pages": [h["page_number"], h["page_number"]], "chunk_id": h["chunk_id"],
               "sentence": w, "how": "retrieval"}
        return ok, round(best, 3), [ref]

    def verify(self, claim: Claim, view: BoundedBookView, meter=None, use_nli=False) -> Claim:
        ok, sc, refs = self.verify_text(claim.text, view, meter, use_nli)
        claim.verified, claim.support, claim.refs = ok, sc, refs
        return claim
