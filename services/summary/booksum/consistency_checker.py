"""Cross-chapter consistency checking against Book Memory (bounded view).  Rules:
 R1 unknown_entity   : proper name in claim not known to memory at this position (hallucinated / future entity)
 R2 chronology       : claims must follow narrative order -> reorder
 R3 repeated_event   : near-duplicate claims (cos > 0.85) or same source sentence -> drop later one
 R4 dead_acts        : character marked dead at chapter d appears as actor in a later claim (no flashback cue)
 R5 relation_conflict: claim asserts relation polarity opposite to memory's relation at that chapter
 R6 forgotten_event  : very important memory event of a chapter represented in the summary but missing -> re-insert (capped)"""
from __future__ import annotations
import re
from .extraction import relation_pairs
from .schema import Claim
from .backends import Embedder

CAP = re.compile(r"\b[A-Z][a-z]+\b")
FLASHBACK = re.compile(r"\b(body|corpse|funeral|death|dead|killed|murder\w*|poison\w*|memory|remembered|late|inherit\w*)\b", re.I)
SKIP = {"The", "A", "An", "He", "She", "It", "They", "In", "On", "At", "But", "And", "As", "After", "Before", "Voss"}  # 'Voss' kept known via memory anyway


class ConsistencyChecker:
    def __init__(self, embedder: Embedder):
        self.emb = embedder

    def check(self, claims: list[Claim], memview, vocab: set | None = None, repair: bool = True):
        issues, out = [], list(claims)
        known = set()
        for n in list(memview.characters()) + list(memview.locations()):
            known |= {t for t in n.split()}
        known |= (vocab or set())   # capitalised words that occur in the ALLOWED text count as grounded
        # R2
        srt = sorted(out, key=lambda c: (c.chapter, c.idx))
        if [id(c) for c in srt] != [id(c) for c in out]:
            issues.append({"rule": "chronology", "detail": "claims reordered into narrative order"})
            out = srt
        # R3
        if len(out) > 1:
            V = self.emb.encode([c.text for c in out])
            keep = []
            for i, c in enumerate(out):
                dup = next((j for j in keep if (c.sent_id is not None and c.sent_id == out[j].sent_id) or float(V[i] @ V[j]) > 0.85), None)
                if dup is not None:
                    issues.append({"rule": "repeated_event", "detail": f"dropped duplicate: {c.text[:60]}"})
                else:
                    keep.append(i)
            out = [out[i] for i in keep]
        # R1, R4, R5
        for c in out:
            for m in CAP.finditer(c.text):
                w = m.group(0)
                if w not in SKIP and w not in known and m.start() > 0:
                    issues.append({"rule": "unknown_entity", "detail": f"'{w}' unknown at chapter {memview.k}: {c.text[:50]}", "chapter": c.chapter})
            for name in memview.characters():
                st = memview.status(name)
                ref = name if name in c.text else name.split()[0]      # full or first name (surnames are shared in families)
                if st and c.chapter > st["chapter"] and ref in c.text and not FLASHBACK.search(c.text):
                    m0 = re.search(re.escape(ref) + r"\s+(?:\w+ed|\w+s)\b", c.text)
                    if m0:
                        issues.append({"rule": "dead_acts", "detail": f"{name} died ch.{st['chapter']} but acts in ch.{c.chapter}: {c.text[:60]}"})
            ents = [(n, "person", m.start()) for n in memview.characters() for m in re.finditer(re.escape(n.split()[-1]), c.text)]
            ents += [(n, "person", m.start()) for n in memview.characters() for m in re.finditer(re.escape(n.split()[0]), c.text)]
            ents = sorted(set(ents), key=lambda e: e[2])
            for a, b, rt, pol in relation_pairs(c.text, ents):
                cur = memview.mem.graph.current_relation(a, b, c.chapter)
                if cur and cur["polarity"] * pol < 0:
                    issues.append({"rule": "relation_conflict", "detail": f"{a}/{b}: claim '{rt}' vs memory '{cur['type']}' at ch.{cur['chapter']}"})
        # R6
        if repair and out:
            have, chaps = {c.sent_id for c in out}, {c.chapter for c in out}
            cap = max(1, int(0.15 * len(out)))
            missing = [e for e in memview.events() if e["chapter"] in chaps and e["event_id"] not in have and e["importance"] >= 0.9
                       and {"revelation", "turning", "death"} & set(e["funcs"])]
            for e in sorted(missing, key=lambda e: -e["importance"])[:cap]:
                issues.append({"rule": "forgotten_event", "detail": f"re-inserted ch.{e['chapter']}: {e['text'][:60]}"})
                out.append(Claim(e["text"], e["event_id"], e["chapter"], e["page"], 10**6 + e["event_id"], e["importance"], e["funcs"], note="repair"))
            out = sorted(out, key=lambda c: (c.chapter, c.idx))
        return out, issues
