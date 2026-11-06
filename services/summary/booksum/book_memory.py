"""Book Memory: persistent, chapter-stamped store of characters, attributes, relationships, events, locations, objects,
timeline, conflicts and revelations.  Built incrementally in reading order.  Every fact carries the chapter in which it
became *knowable*, so `BoundedMemoryView(memory, k)` is exactly "what a reader at chapter k can know" (spoiler-safe)."""
from __future__ import annotations
import json, re
from collections import defaultdict
from .character_graph import CharacterGraph
from .extraction import relation_pairs, appositives, OBJECT_WORDS, RX, EntityExtractor, TITLES
from .utils import content_tokens

DEATH_RX = re.compile(r"\b(died|was killed|was murdered|was poisoned|found dead|lay dead|was found dead)\b", re.I)
OPEN_RX = re.compile(r"\b(secret|missing|vanish\w*|disappear\w*|refused to say|wondered|unknown|blackmail\w*|"
                     r"threat\w*|warning|poisoned|cut the|unanswered|mystery)\b", re.I)
RESOLVE_RX = re.compile(r"\b(confess\w*|admit\w*|reveal\w*|explain\w*|arrest\w*|truth|found|returned|came back|realis\w*|"
                        r"confirmed|written|wrote)\b", re.I)


class BookMemory:
    def __init__(self):
        self.characters: dict[str, dict] = {}
        self.locations: dict[str, dict] = {}
        self.objects: dict[str, dict] = {}
        self.events: list[dict] = []
        self.conflicts: list[dict] = []
        self.chapter_stats: dict[str, dict] = {}
        self.graph = CharacterGraph()

    def pruned(self, k: int) -> "BookMemory":
        """Copy of the memory containing ONLY facts knowable at chapter k (future facts are not even resident in RAM)."""
        m = BookMemory()
        for store in ("characters", "locations"):
            for n, c in getattr(self, store).items():
                if c["first_seen"] <= k:
                    getattr(m, store)[n] = {"first_seen": c["first_seen"],
                                            "mentions": {ch: v for ch, v in c["mentions"].items() if int(ch) <= k},
                                            "attrs": [a for a in c["attrs"] if a["chapter"] <= k],
                                            "status": [s for s in c["status"] if s["chapter"] <= k]}
        for o, ob in self.objects.items():
            if ob["first_seen"] <= k:
                m.objects[o] = {"first_seen": ob["first_seen"], "events": [e for e in ob["events"] if e[0] <= k]}
        m.events = [e for e in self.events if e["chapter"] <= k]
        for c in self.conflicts:
            if c["opened"] <= k:
                c = dict(c)
                if c["resolved"] is not None and c["resolved"] > k:
                    c.update(resolved=None, resolved_text=None, resolved_sent=None)
                m.conflicts.append(c)
        m.chapter_stats = {ch: v for ch, v in self.chapter_stats.items() if int(ch) <= k}
        for key, e in self.graph.edges.items():
            co = {ch: v for ch, v in e["co"].items() if int(ch) <= k}
            hist = [h for h in e["history"] if h["chapter"] <= k]
            if co or hist:
                m.graph.edges[key] = {"a": e["a"], "b": e["b"], "co": co, "history": hist}
        return m

    def to_json(self) -> str:
        return json.dumps({k: (v.to_dict() if isinstance(v, CharacterGraph) else v) for k, v in self.__dict__.items()})

    @classmethod
    def from_json(cls, s):
        d = json.loads(s)
        m = cls()
        for k, v in d.items():
            setattr(m, k, CharacterGraph.from_dict(v) if k == "graph" else v)
        return m


class MemoryBuilder:
    """Consumes annotated sentences chapter by chapter (reading order) and updates the BookMemory."""

    def __init__(self, memory: BookMemory | None = None):
        self.m = memory or BookMemory()
        self.open_idx: list[int] = []

    def process_chapter(self, chapter: int, rows: list[dict], extractor: EntityExtractor):
        m = self.m
        for r in rows:
            ents = [tuple(e) for e in r["entities"]]
            names = [e[0] for e in ents]
            for name, kind, *_ in ents:
                store = m.characters if kind == "person" else m.locations
                c = store.setdefault(name, {"first_seen": chapter, "mentions": {}, "attrs": [], "status": []})
                c["mentions"][str(chapter)] = c["mentions"].get(str(chapter), 0) + 1
            for name, role in appositives(r["text"], extractor):
                # "Fritz, my eldest son, ..." names a person even when the entity extractor missed them in this sentence
                c = m.characters.setdefault(name, {"first_seen": chapter, "mentions": {}, "attrs": [], "status": []})
                c["attrs"].append({"chapter": chapter, "key": "role", "value": role, "sent_id": r["sent_id"]})
            for m_ in re.finditer(r"\b(" + "|".join(TITLES) + r")\.?\s+(?:[A-Z][a-z]+\s+)?([A-Z][a-z]+)", r["text"]):
                tgt = extractor._resolve(m_.group(2))
                if tgt in m.characters and not any(a["value"] == m_.group(1) for a in m.characters[tgt]["attrs"]):
                    m.characters[tgt]["attrs"].append({"chapter": chapter, "key": "title", "value": m_.group(1), "sent_id": r["sent_id"]})
            for n, kind, *_ in ents:
                if kind == "person" and re.search(re.escape(n.split()[-1]) + r"\b[^.]{0,40}?\b(died|was killed|was murdered|"
                                                  r"was poisoned|lay dead|was found dead)\b", r["text"]):
                    m.characters[n]["status"].append({"chapter": chapter, "value": "dead", "sent_id": r["sent_id"]})
            persons = [n for n, k, *_ in ents if k == "person"]
            for a, b, rt, pol in relation_pairs(r["text"], ents):
                m.graph.add(a, b, chapter, r["sent_id"], rt, pol)
            for i, a in enumerate(dict.fromkeys(persons)):
                for b in list(dict.fromkeys(persons))[i + 1:]:
                    m.graph.add(a, b, chapter, r["sent_id"], "co-occurs")
            for o in OBJECT_WORDS.findall(r["text"]):
                o = o.lower()
                ob = m.objects.setdefault(o, {"first_seen": chapter, "events": []})
                ob["events"].append([chapter, r["sent_id"]])
            imp = round(0.5 * r["event_score"] + 0.5 * max(r["funcs"].values(), default=0), 3)
            if imp >= 0.3:
                m.events.append({"event_id": r["sent_id"], "chapter": chapter, "page": r["page_number"], "text": r["text"],
                                 "entities": names, "funcs": r["funcs"], "importance": imp})
            self._conflicts(chapter, r)

    def _conflicts(self, chapter, r):
        toks = set(content_tokens(r["text"]))
        for ci in self.open_idx[:]:
            c = self.m.conflicts[ci]
            if c["opened"] <= chapter and r["sent_id"] != c["sent_id"] and RESOLVE_RX.search(r["text"]) \
                    and len(toks & set(c["tokens"])) >= 3:
                c.update(resolved=chapter, resolved_text=r["text"], resolved_sent=r["sent_id"])
                self.open_idx.remove(ci)
        if OPEN_RX.search(r["text"]) and r["event_score"] >= 0.12:
            self.m.conflicts.append({"opened": chapter, "sent_id": r["sent_id"], "text": r["text"],
                                     "tokens": sorted(set(content_tokens(r["text"]))), "resolved": None})
            self.open_idx.append(len(self.m.conflicts) - 1)


class BoundedMemoryView:
    """Read-only snapshot of BookMemory as of `max_chapter` -- the only memory object the summariser may touch."""

    def __init__(self, mem: BookMemory, max_chapter: int):
        self.mem, self.k = mem, max_chapter
        self._cent = mem.graph.centrality(max_chapter)

    def characters(self) -> dict:
        return {n: c for n, c in self.mem.characters.items() if c["first_seen"] <= self.k}

    def locations(self) -> dict:
        return {n: c for n, c in self.mem.locations.items() if c["first_seen"] <= self.k}

    def first_seen(self, name):
        c = self.mem.characters.get(name) or self.mem.locations.get(name)
        return c["first_seen"] if c and c["first_seen"] <= self.k else None

    def centrality(self, name) -> float:
        return self._cent.get(name, 0.0)

    def role(self, name) -> str | None:
        attrs = [a for a in self.mem.characters.get(name, {}).get("attrs", []) if a["chapter"] <= self.k]
        roles = [a["value"] for a in attrs if a["key"] == "role"] or [a["value"] for a in attrs if a["key"] == "title"]
        return roles[0] if roles else None

    def status(self, name):
        s = [x for x in self.mem.characters.get(name, {}).get("status", []) if x["chapter"] <= self.k]
        return s[-1] if s else None

    def events(self, chapter=None, lo=None, hi=None):
        out = [e for e in self.mem.events if e["chapter"] <= self.k]
        if chapter is not None:
            out = [e for e in out if e["chapter"] == chapter]
        if lo is not None:
            out = [e for e in out if lo < e["chapter"] <= (hi or self.k)]
        return out

    def open_conflicts(self, as_of=None):
        k = as_of or self.k
        return [c for c in self.mem.conflicts if c["opened"] <= k and (c["resolved"] is None or c["resolved"] > k)]

    def resolved_between(self, lo, hi):
        return [c for c in self.mem.conflicts if c["resolved"] is not None and lo < c["resolved"] <= hi]

    def opened_between(self, lo, hi):
        return [c for c in self.mem.conflicts if lo < c["opened"] <= hi]

    def new_characters(self, lo, hi):
        return [n for n, c in self.mem.characters.items() if lo < c["first_seen"] <= hi and hi <= self.k]

    def relation_changes(self, lo, hi):
        return self.mem.graph.changes(lo, min(hi, self.k))

    def chapter_stats(self, ch):
        return self.mem.chapter_stats.get(str(ch))
