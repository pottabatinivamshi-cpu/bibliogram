"""Temporal character relationship graph.  Every edge keeps a chapter-stamped history, so the graph can be *snapshotted*
at any reading position (spoiler-safe) and differenced between two positions (reader delta)."""
from __future__ import annotations
from collections import defaultdict


def _key(a, b):
    return "|".join(sorted((a, b)))


class CharacterGraph:
    def __init__(self):
        self.edges: dict[str, dict] = {}

    def add(self, a, b, chapter, sent_id, rtype="co-occurs", polarity=0):
        e = self.edges.setdefault(_key(a, b), {"a": min(a, b), "b": max(a, b), "co": {}, "history": []})
        e["co"][str(chapter)] = e["co"].get(str(chapter), 0) + (0.5 if rtype == "co-occurs" else 1.0)
        if rtype != "co-occurs":
            e["history"].append({"chapter": chapter, "type": rtype, "polarity": polarity, "sent_id": sent_id})

    def weight(self, key, max_chapter):
        return sum(v for c, v in self.edges[key]["co"].items() if int(c) <= max_chapter)

    def history(self, a, b, max_chapter, min_chapter=0):
        e = self.edges.get(_key(a, b))
        return [h for h in (e["history"] if e else []) if min_chapter < h["chapter"] <= max_chapter]

    def current_relation(self, a, b, max_chapter):
        h = self.history(a, b, max_chapter)
        return h[-1] if h else None

    def centrality(self, max_chapter) -> dict:
        deg = defaultdict(float)
        for k, e in self.edges.items():
            w = self.weight(k, max_chapter)
            if w > 0:
                deg[e["a"]] += w
                deg[e["b"]] += w
        m = max(deg.values(), default=1.0)
        return {n: v / m for n, v in deg.items()}

    def changes(self, lo, hi):
        """Typed relationship events with lo < chapter <= hi."""
        out = []
        for e in self.edges.values():
            for h in e["history"]:
                if lo < h["chapter"] <= hi:
                    out.append({"pair": (e["a"], e["b"]), **h})
        return sorted(out, key=lambda x: (x["chapter"], x["sent_id"]))

    def to_networkx(self, max_chapter):
        import networkx as nx
        g = nx.Graph()
        for k, e in self.edges.items():
            if self.weight(k, max_chapter) > 0:
                rel = self.current_relation(e["a"], e["b"], max_chapter)
                g.add_edge(e["a"], e["b"], weight=self.weight(k, max_chapter), relation=rel["type"] if rel else "co-occurs")
        return g

    def to_dict(self):
        return self.edges

    @classmethod
    def from_dict(cls, d):
        g = cls()
        g.edges = d
        return g
