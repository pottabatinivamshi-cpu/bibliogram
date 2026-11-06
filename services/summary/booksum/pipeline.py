"""End-to-end book summarization pipeline.

    ingest  ->  genre (weighted keywords + chapter votes, LLM tie-break when unsure; cached per book)
            ->  select (salience + density + MMR + memory repair + five-question coverage)
            ->  write (booksum.writer: golden-rule + genre prompt, staged for long inputs)
            ->  verify (sentence-level grounding)  ->  paragraphs
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from types import SimpleNamespace

from .backends import HashingEmbedder, ExtractiveGenerator, Embedder, Generator
from .book_memory import BookMemory, MemoryBuilder, BoundedMemoryView
from .config import PipelineConfig
from .consistency_checker import ConsistencyChecker
from .database import SQLiteRepository
from .evidence_verifier import EvidenceVerifier
from .extraction import EntityExtractor, function_scores, event_score
from .genre_classifier import GenreClassifier, GenreResult, llm_tiebreak
from .narrative_density import DensityEstimator, semantic_change, summary_budget, tier as tier_of
from .parser import parse_raw_text, segment_book
from .profiles import family_of, normalize_genre
from .reader_state import ReaderState
from .retriever import Retriever
from .schema import Claim, ChapterNode, SummaryRequest, SummaryResult
from .spoiler_controller import SpoilerController, Boundary, SpoilerViolation
from .summarizer import (SalienceScorer, mmr_select, page_retention, to_claim, compose, assign_sections,
                         character_cards, ensure_coverage)
from .utils import Meter, Profiler, est_tokens
from .writer import Evidence, SummaryWriter, WriteResult


def _clamp(x, lo, hi):
    return int(max(lo, min(hi, x)))


def _mean_vectors(vectors):
    vectors = list(vectors)
    if not vectors:
        return []
    return [sum(values) / len(vectors) for values in zip(*vectors)]


LEVEL_TASKS = {
    "page": "Summarize this page in one short paragraph: what happens or what is explained, and why it matters.",
    "section": "Summarize this passage in one short paragraph: what happens or what is explained, and why it matters.",
    "chapter": ("Summarize this chapter. Explain what happens or what is argued, why it happens, and how it moves "
                "the book forward. Keep cause and effect clear and introduce each important person or idea the "
                "first time it appears."),
    "part": ("Summarize this part of the book. Follow the main line of events or argument, the key people or "
             "ideas, the turning points and where things stand at the end. Group related points instead of going "
             "chapter by chapter."),
    "book": ("Summarize the book from the beginning to {end}. Follow the main line of events or argument, the key "
             "people or ideas and what they want, the turning points and the outcome. Group related points "
             "instead of going chapter by chapter."),
}


class BookSummarizationPipeline:

    def __init__(self, repo: SQLiteRepository, cfg: PipelineConfig | None = None, embedder: Embedder | None = None,
                 generator: Generator | None = None, nli=None):
        self.repo = repo
        self.cfg = cfg or PipelineConfig()
        self.emb = embedder or HashingEmbedder()
        self.gen = generator or ExtractiveGenerator()
        self.ctrl = SpoilerController(repo)
        self.retriever = Retriever(self.emb)
        self.verifier = EvidenceVerifier(self.retriever, self.emb, self.cfg, nli)
        self.checker = ConsistencyChecker(self.emb)
        self.genre_clf = GenreClassifier()
        self.writer = SummaryWriter(self.gen, self.emb, self.cfg)
        self._mem_json: dict[str, str] = {}
        self._nodes: dict = {}
        self._genre_cache: dict = {}
        self._names_cache: dict = {}

    # =========================================================
    # INGESTION
    # =========================================================

    def ingest(self, meta: dict, raw_text: str, chapters: list[dict] | None = None):
        """chapters: already-split sections ({title, text}) from a format-specific reader such as
        booksum.gutenberg; when None the raw text goes through parse_raw_text."""
        cfg = self.cfg
        parsed = chapters if chapters is not None else parse_raw_text(raw_text)
        seg = segment_book([dict(c) for c in parsed], cfg.page_words, cfg.pages_per_section)
        self.repo.add_book(meta, seg)
        ex = EntityExtractor()
        builder = MemoryBuilder()
        centroids = []
        bid = meta["book_id"]

        for ch in seg:
            rows, cvecs, idx = [], [], 0
            for pg in ch["pages"]:
                page_rows = []
                fm = defaultdict(float)
                for s in pg["sentences"]:
                    ents = ex.extract(s)
                    funcs = function_scores(s)
                    ev = event_score(s, len({e[0] for e in ents}))
                    for f, v in funcs.items():
                        fm[f] += v / len(pg["sentences"])
                    page_rows.append(dict(text=s, entities=[[n, k, st] for n, k, st in ents], funcs=funcs,
                                          event_score=ev))
                text = " ".join(pg["sentences"])
                vec = self.emb.encode([text])[0]
                cvecs.append(vec)
                cid = self.repo.add_chunk(bid, ch["chapter_id"], ch["number"], pg["page"], pg["section"], text,
                                          dict(fm), vec)
                for r in page_rows:
                    r.update(chapter_number=ch["number"], page_number=pg["page"], idx=idx)
                    r["sent_id"] = self.repo.add_sentence(bid, ch["number"], pg["page"], cid, idx, r["text"],
                                                          r["entities"], r["funcs"], r["event_score"])
                    rows.append(r)
                    idx += 1

            cvec = _mean_vectors(cvecs) if cvecs else [0.0] * getattr(self.emb, "dim", 1)
            prior = _mean_vectors(centroids) if centroids else None
            builder.m.chapter_stats[str(ch["number"])] = {
                "sem_change": semantic_change(cvec, prior),
                "n_sentences": len(rows),
                "n_words": sum(len(r["text"].split()) for r in rows),
            }
            centroids.append(cvec)
            builder.process_chapter(ch["number"], rows, ex)

        self.repo.save_memory(bid, builder.m.to_json())
        self.repo.db.commit()
        self._mem_json[bid] = builder.m.to_json()
        self._nodes.clear()

    # =========================================================
    # HELPERS
    # =========================================================

    def _memview(self, book_id, k):
        if book_id not in self._mem_json:
            self._mem_json[book_id] = self.repo.load_memory(book_id)
        return BoundedMemoryView(BookMemory.from_json(self._mem_json[book_id]).pruned(k), k)

    def context(self, req: SummaryRequest, intent: str | None = None, meter: Meter | None = None):
        """Public: everything needed to select and write for one request (boundary, genre, memory, scores)."""
        return self._ctx(req, intent or req.intent, meter or Meter())

    def _ctx(self, req: SummaryRequest, intent: str, meter: Meter):
        cfg = self.cfg
        book = self.repo.get_book(req.book_id)
        total = book["total_chapters"]
        requested = self.ctrl.make_boundary(req.book_id, req.boundary_mode, req.current_chapter, req.up_to,
                                            req.current_page)
        boundary = requested if cfg.use_spoiler else Boundary(total)
        view = self.ctrl.view(req.book_id, boundary)
        meta = view.meta()

        forced = normalize_genre(req.genre_override) or normalize_genre(meta.get("genre"))
        if forced:
            genre_info = GenreResult(forced, family_of(forced), 1.0, method="user")
        else:
            genre_info = self.detect_genre(req.book_id, view, boundary, book.get("title") or "")
        genre, family = genre_info.genre, genre_info.family
        memview = self._memview(req.book_id, boundary.max_chapter)
        scorer = SalienceScorer(genre, intent, memview, cfg, embedder=self.emb)

        rows_by_ch = defaultdict(list)
        for r in view.sentences():
            rows_by_ch[r["chapter_number"]].append(r)

        est = DensityEstimator(scorer.g)
        D = {}
        for ch, rows in rows_by_ch.items():
            if not cfg.use_density:
                D[ch] = 0.5
                continue
            n_new = sum(1 for c in (list(memview.characters().values()) + list(memview.locations().values()))
                        if c["first_seen"] == ch)
            st = memview.chapter_stats(ch) or {}
            D[ch] = est.density(rows, n_new, st.get("sem_change"))

        return SimpleNamespace(req=req, requested=requested, boundary=boundary, view=view, genre=genre,
                               family=family, genre_info=genre_info, intent=intent, mem=memview, scorer=scorer,
                               rows=rows_by_ch, D=D, meter=meter, cfg=cfg, title=book.get("title") or req.book_id,
                               total_chapters=total)

    def detect_genre(self, book_id, view, boundary, title: str = "") -> GenreResult:
        """Keyword genre detection on the visible text (+ chapter votes, title hint). Cached per book and boundary.
        When the keywords are not conclusive and a model is loaded, the model breaks the tie with one short call."""
        key = (book_id, boundary.max_chapter, boundary.max_page)
        if key in self._genre_cache:
            return self._genre_cache[key]
        chunks = view.chunks()
        by_ch: dict[int, list[str]] = defaultdict(list)
        for c in chunks:
            by_ch[c["chapter_number"]].append(c["text"])
        chapters = [" ".join(v) for _, v in sorted(by_ch.items())]
        res = self.genre_clf.classify(" ".join(chapters), chapters, title)
        if res.uncertain and self.cfg.use_llm_genre and self.writer.can_write and chunks:
            picks = [chunks[int(len(chunks) * f)]["text"] for f in (0.2, 0.5, 0.8)]
            samples = [" ".join(t.split()[:250]) for t in picks]
            g = llm_tiebreak(self.gen, res, samples)
            if g and g != res.genre:
                res.secondary = res.genre if res.genre in res.scores else res.secondary
                res.genre, res.family, res.method = g, family_of(g), "keywords+llm"
            elif g:
                res.method = "keywords+llm"
        self._genre_cache[key] = res
        return res

    def known_names(self, ctx) -> set[str]:
        """Capitalised words anywhere in the visible text: a name the writer uses must exist in the book."""
        key = (ctx.req.book_id, ctx.boundary.max_chapter, ctx.boundary.max_page)
        if key not in self._names_cache:
            self._names_cache[key] = {w for rows in ctx.rows.values() for r in rows
                                      for w in re.findall(r"\b[A-Z][a-zA-Z'\-]+\b", r["text"])}
        return self._names_cache[key]

    def _tier(self, D):
        if self.cfg.use_adaptive and self.cfg.use_density:
            return tier_of(D, self.cfg.tier_thresholds)
        return 2

    def _context_str(self, ctx, ch):
        ps = sorted(ctx.mem.characters(), key=lambda n: -ctx.mem.centrality(n))[:3]
        return "; ".join(f"{p} ({ctx.mem.role(p) or 'character'})" for p in ps)

    # ---------------- writer helpers (also used by run_pdf.py) ----------------

    _QUOTED = re.compile(r"[“\"][^”\"]{0,600}[”\"]")
    _INTRO = re.compile(r"\b(?:[Mm]y name(?:'s|’s| is)|I am|I'm|I’m|[Cc]all me)\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)(?!['’]s)\b")
    _VOCATIVE = re.compile(r"(?:,\s*|[“\"]\s*)([A-Z][a-z]{2,})(?=\s*[.?!,]\s*[”\"]|,\s)")

    def narrator(self, ctx) -> str:
        """Name of a first-person narrator, or "" if the book is not in the first person, or "?" if it is but the name
        is not clear. Evidence: self-introductions ("my name is Theo") and how other characters address the narrator
        in dialogue (a name spoken to the narrator often, but rarely used in the narration itself)."""
        key = ("narrator", ctx.req.book_id, ctx.boundary.max_chapter)
        if key in self._names_cache:
            return self._names_cache[key]
        text = " ".join(r["text"] for ch in sorted(ctx.rows) for r in ctx.rows[ch])
        quotes = self._QUOTED.findall(text)
        narration = self._QUOTED.sub(" ", text)
        n_words = max(1, len(narration.split()))
        first_person = len(re.findall(r"\bI\b", narration)) * 1000 / n_words
        result = ""
        if first_person >= 8:
            intro = Counter(m.group(1).split()[0] for m in self._INTRO.finditer(text))
            voc = Counter(m.group(1) for q in quotes for m in self._VOCATIVE.finditer(q))
            said = Counter(re.findall(r"\b[A-Z][a-z]{2,}\b", narration))
            stop = {"The", "And", "But", "Then", "What", "Yes", "Well", "Please", "Thanks", "Thank", "Sorry", "Oh",
                    "Look", "Listen", "Okay", "Come", "Hello", "Good", "God", "Sir", "Madam", "Darling", "Doctor"}
            cands = []
            for name in set(intro) | set(voc):
                if name in stop:
                    continue
                score = 5 * intro[name] + voc[name]
                if voc[name] and said[name] > 2 * voc[name] and not intro[name]:
                    continue      # used freely in the narration: a character the narrator talks about, not to
                cands.append((score, name))
            cands.sort(reverse=True)
            if cands and cands[0][0] >= 4 and (len(cands) == 1 or cands[0][0] >= 1.5 * cands[1][0]):
                result = cands[0][1]
                full = Counter(re.findall(rf"\b{result} [A-Z][a-z]+\b", text)).most_common(1)
                if full and full[0][1] >= 2 and full[0][0].split()[1] not in stop:
                    result = full[0][0]
            else:
                result = "?"
        self._names_cache[key] = result
        return result

    def people_notes(self, ctx, k: int = 6) -> str:
        """Short character index from Book Memory, bounded by the spoiler boundary (fiction / history / general)."""
        if not self.cfg.use_memory or ctx.family in ("nonfiction", "science"):
            return ""
        lines = []
        nar = self.narrator(ctx) if ctx.family in ("fiction", "general") else ""
        if nar == "?":
            lines.append("NARRATOR: the story is told in the first person ('I'); the name is not certain, so call "
                         "this person 'the narrator'")
        elif nar:
            lines.append(f"NARRATOR: the 'I' of the story is {nar}")
        for c in character_cards(ctx.mem, k=k):
            if ctx.mem.centrality(c["name"]) <= 0 and len(lines) >= 3:
                continue
            bits = [c["name"]]
            if c.get("role"):
                bits.append(c["role"])
            if c.get("first_seen"):
                bits.append(f"first appears in chapter {c['first_seen']}")
            if c.get("relations"):
                bits.append("relations: " + ", ".join(c["relations"][:3]))
            lines.append("; ".join(bits))
        return "\n".join(lines)

    def boundary_note(self, ctx) -> str:
        if ctx.boundary.max_chapter < ctx.total_chapters:
            return (f"The reader has only read up to chapter {ctx.boundary.max_chapter}. Summarize only that far and "
                    "do not hint at what comes later.")
        return ""

    @staticmethod
    def target_words(kind: str, source_words: int) -> tuple[int, int]:
        """(target words, paragraphs) - concise but complete (golden rule 8)."""
        if kind in ("page", "section"):
            t = _clamp(0.25 * source_words, 50, 130)
            return t, 1
        if kind == "chapter":
            t = _clamp(0.12 * source_words, 100, 420)
            return t, 1 if t < 170 else (2 if t < 320 else 3)
        if kind == "part":
            t = _clamp(0.04 * source_words, 200, 600)
            return t, max(2, round(t / 170))
        t = _clamp(0.01 * source_words, 200, 450)      # a book-level summary is a gist, not a retelling
        return t, max(2, round(t / 170))

    def write_claims(self, claims: list[Claim], ctx, task: str, label: str = "", target_words: int = 150,
                     n_paragraphs: int = 1, extra_support: list[str] | None = None,
                     people: bool = True) -> WriteResult:
        ev = [Evidence(c.text, c.chapter, c.page, c.sent_id) for c in sorted(claims, key=lambda c: (c.chapter, c.idx))]
        return self.writer.write(ev, task, title=ctx.title, genre=ctx.genre, family=ctx.family, section_label=label,
                                 people_notes=self.people_notes(ctx) if people else "",
                                 boundary_note=self.boundary_note(ctx), target_words=target_words,
                                 n_paragraphs=n_paragraphs, extra_support=extra_support,
                                 known_names=self.known_names(ctx))

    # =========================================================
    # FINALIZE (evidence verification of selected sentences)
    # =========================================================

    def _finalize(self, sel, pool, ch, ctx, tier):
        cfg, meter = self.cfg, ctx.meter
        texts = [u.text for u in sel]

        if tier == 0 or not sel or not cfg.sentence_rewrite:
            out = texts
        else:
            context = self._context_str(ctx, ch) if tier >= 2 else ""
            fed = " ".join(texts) if tier == 1 else " ".join(u.text for u in pool) + " " + context
            out = self.gen.realize(texts, context, tier)
            meter.add("generator", est_tokens(fed), est_tokens(" ".join(out)))

        claims = []
        for u, t in zip(sel, out):
            c = to_claim(u, tier)
            c.text = t
            c.refs = [{"chapter": u.chapter, "pages": [u.page, u.page], "sentence": u.text, "how": "provenance"}]
            claims.append(c)

        if cfg.use_evidence and cfg.sentence_rewrite:
            kept = []
            for c, u in zip(claims, sel):
                self.verifier.verify(c, ctx.view, meter, use_nli=tier >= 2)
                if not c.verified and c.text != u.text:
                    c.text = u.text
                    self.verifier.verify(c, ctx.view, meter, use_nli=tier >= 2)
                    c.note = "reverted_to_source"
                    meter.c["claims_reverted"] += 1
                if c.verified:
                    kept.append(c)
                else:
                    meter.c["claims_removed"] += 1
            claims = kept
        elif cfg.use_evidence:
            for c in claims:          # source sentences are their own evidence
                c.verified, c.support = True, 1.0
        return claims

    # =========================================================
    # REPAIR
    # =========================================================

    def _repair(self, sel, units, ch, ctx, budget):
        if not self.cfg.use_memory or not units:
            return sel
        sel = list(sel)
        ids = {u.sent_id for u in sel}
        top = max(units, key=lambda u: u.score)
        if top.sent_id not in ids:
            if len(sel) >= budget and sel:
                sel.remove(min(sel, key=lambda u: u.score))
            sel.append(top)
            ids.add(top.sent_id)

        text = " ".join(u.text for u in sel)
        added = 0
        for n, c in ctx.mem.characters().items():
            if (c["first_seen"] == ch and c["mentions"].get(str(ch), 0) >= 2 and n.split()[-1] not in text
                    and added < 1):
                hits = self.retriever.search(ctx.view, f"{n} {ctx.mem.role(n) or ''}", k=1, chapter=ch,
                                             fweights=ctx.scorer.fweights(), focal=[n])
                cands = [u for u in units if n in [e[0] for e in u.entities]]
                if hits:
                    page_c = [u for u in cands if u.page == hits[0]["page_number"]]
                    cands = page_c or cands
                if cands:
                    best = max(cands, key=lambda u: u.score)
                    if best.sent_id not in ids:
                        sel.append(best)
                        ids.add(best.sent_id)
                        added += 1
        return sorted(sel, key=lambda u: u.idx)

    # =========================================================
    # CHAPTER
    # =========================================================

    def _chapter_node(self, ch, ctx):
        b = ctx.boundary
        key = (ctx.req.book_id, ch, ctx.genre, ctx.intent, self.cfg.tag(), b.max_chapter,
               b.max_page if ch == b.max_chapter else None)
        if key in self._nodes:
            ctx.meter.c["node_cache_hits"] += 1
            return self._nodes[key]

        rows = ctx.rows[ch]
        units = ctx.scorer.score_rows(rows)
        pages = defaultdict(list)
        for u in units:
            pages[u.page].append(u)
        pool = [u for p in sorted(pages) for u in page_retention(pages[p])]

        D = ctx.D[ch]
        tier = self._tier(D)
        budget = summary_budget(len(rows), D, self.cfg.base_ratio, ctx.scorer.budget_scale, self.cfg.use_density,
                                self.cfg.min_sentences)
        budget = min(budget, self.cfg.max_chapter_sentences)

        sel = mmr_select(pool, budget, self.emb, self.cfg.mmr_lambda)
        sel = self._repair(sel, units, ch, ctx, budget)
        if self.cfg.use_coverage:
            sel = ensure_coverage(sel, units)

        node = ChapterNode(ch, D, tier, budget, len(pool), self._finalize(sel, pool, ch, ctx, tier), len(rows))
        self._nodes[key] = node
        return node

    def chapter_claims(self, ch, ctx) -> list[Claim]:
        return self._chapter_node(ch, ctx).claims

    # =========================================================
    # PARTS / BOOK
    # =========================================================

    def _part_ranges(self, ctx):
        meta = self.repo.get_book(ctx.req.book_id)
        vis = list(ctx.rows)
        if meta.get("parts"):
            return [[c for c in range(a, b + 1) if c in ctx.rows] for a, b in meta["parts"]]
        n = max(1, self.cfg.n_parts)
        size = max(1, -(-len(vis) // n))
        return [vis[i:i + size] for i in range(0, len(vis), size)]

    def _part_claims(self, chapters, ctx, ratio=0.5):
        nodes = [self._chapter_node(c, ctx) for c in chapters if c in ctx.rows]
        return compose([(n.claims, n.density) for n in nodes], ratio, self.cfg.use_density), nodes

    def _book_claims(self, ctx):
        kids, nodes = [], []
        parts = [chs for chs in self._part_ranges(ctx) if chs]
        print(f"📚 Selecting evidence: {len(parts)} part(s), {len(ctx.rows)} chapter(s)", flush=True)
        for chs in parts:
            cl, nd = self._part_claims(chs, ctx, 0.6)
            kids.append((cl, sum(n.density for n in nd) / len(nd)))
            nodes += nd
        return compose(kids, 0.6, self.cfg.use_density), nodes

    # =========================================================
    # SMALL LEVEL
    # =========================================================

    def _small_level(self, ctx, rows_sel, ch):
        units = ctx.scorer.score_rows(rows_sel)
        D = ctx.D[ch]
        b = summary_budget(len(rows_sel), D, 0.4, ctx.scorer.budget_scale, self.cfg.use_density)
        sel = mmr_select(units, b, self.emb, self.cfg.mmr_lambda)
        if self.cfg.use_coverage:
            sel = ensure_coverage(sel, units, max_extra=1)
        return self._finalize(sel, units, ch, ctx, self._tier(D))

    def passage_claims(self, ctx, rows_sel, ch) -> list[Claim]:
        return self._small_level(ctx, rows_sel, ch)

    # =========================================================
    # DELTA
    # =========================================================

    def _delta(self, ctx, st: ReaderState, since: int | None):
        lo, hi = (since if since is not None else st.last_summary_position, ctx.boundary.max_chapter)
        by_id = {r["sent_id"]: r for rows in ctx.rows.values() for r in rows}
        ref = lambda sid: ([{"chapter": by_id[sid]["chapter_number"], "pages": [by_id[sid]["page_number"]] * 2,
                             "sentence": by_id[sid]["text"], "how": "memory_provenance"}] if sid in by_id else [])
        mk = lambda text, sid, ch, note: Claim(text, sid, ch, by_id.get(sid, {}).get("page_number", 0),
                                               by_id.get(sid, {}).get("idx", 0), 1.0, {}, 0, ref(sid), True, 1.0, note)
        secs: dict[str, list[Claim]] = {}
        if hi <= lo:
            return {}, [], {"lo": lo, "hi": hi, "empty": True}

        nodes = [self._chapter_node(c, ctx) for c in range(lo + 1, hi + 1) if c in ctx.rows]
        main = compose([(n.claims, n.density) for n in nodes], 1.0, self.cfg.use_density)
        secs[f"What's new since chapter {lo}"] = main
        newc = [n for n in ctx.mem.new_characters(lo, hi) if n not in st.known_characters]
        secs["New characters"] = [
            mk(f"{n}" + (f" ({ctx.mem.role(n)})" if ctx.mem.role(n) else "")
               + f", first appears in chapter {ctx.mem.first_seen(n)}.",
               next((a["sent_id"] for a in ctx.mem.mem.characters[n]["attrs"]), None) or 0,
               ctx.mem.first_seen(n), "memory")
            for n in newc]
        secs["Relationship changes"] = [
            mk(f"{h['pair'][0]} & {h['pair'][1]}: {h['type']} (chapter {h['chapter']}).", h["sent_id"], h["chapter"],
               "memory")
            for h in ctx.mem.relation_changes(lo, hi) if h["type"] != "family"][:5]
        secs["Threads resolved"] = [mk(c["resolved_text"], c["resolved_sent"], c["resolved"], "memory")
                                    for c in ctx.mem.resolved_between(lo, hi)][:3]
        secs["Still open"] = [mk(c["text"], c["sent_id"], c["opened"], "memory") for c in ctx.mem.open_conflicts()][:3]
        secs = {k: v for k, v in secs.items() if v}
        info = {"lo": lo, "hi": hi, "new_characters": newc,
                "n_resolved": len(secs.get("Threads resolved", [])), "n_open": len(secs.get("Still open", []))}
        return secs, main, info

    # =========================================================
    # PUBLIC API
    # =========================================================

    def summarize(self, req: SummaryRequest, track_memory: bool = False, write: bool = True) -> SummaryResult:
        meter = Meter()
        with Profiler(mem=track_memory) as prof:
            res = self._summarize(req, meter, write)
        res.latency_s = prof.latency_s
        res.peak_mb = prof.peak_mb
        res.cost = meter.as_dict()
        return res

    def _summarize(self, req: SummaryRequest, meter: Meter, write: bool = True):
        cfg = self.cfg
        intent = "what_changed" if (req.level == "delta" and req.intent == "default") else req.intent
        ctx = self._ctx(req, intent, meter)
        view, b = ctx.view, ctx.boundary
        claims, sections, delta, nodes = [], {}, None, []
        lvl, tgt = req.level, req.target
        source_rows: list[dict] = []
        label = ""

        if lvl == "page":
            p = int(tgt)
            pg = view.get_pages(p, p)
            ch = pg[0]["chapter_number"]
            source_rows = view.sentences(chapter=ch, pages=(p, p))
            claims = self._small_level(ctx, source_rows, ch)
            label = f"Page {p} (chapter {ch})"
        elif lvl == "section":
            ch, sec = tgt
            pages = [c["page_number"] for c in view.chunks(ch) if c["section_idx"] == sec]
            source_rows = view.sentences(chapter=ch, pages=(min(pages), max(pages)))
            claims = self._small_level(ctx, source_rows, ch)
            label = f"Chapter {ch}, section {sec}"
        elif lvl == "chapter":
            ch = int(tgt if tgt is not None else b.max_chapter)
            chap = view.get_chapter(ch)
            nodes = [self._chapter_node(ch, ctx)]
            claims = nodes[0].claims
            source_rows = ctx.rows[ch]
            label = chap.get("title") or f"Chapter {ch}"
        elif lvl == "part":
            chs = self._part_ranges(ctx)[int(tgt) - 1]
            if not chs:
                raise SpoilerViolation("part lies entirely beyond the spoiler boundary")
            claims, nodes = self._part_claims(chs, ctx)
            source_rows = [r for c in chs for r in ctx.rows[c]]
            label = f"Part {tgt} (chapters {chs[0]}-{chs[-1]})"
        elif lvl == "book":
            claims, nodes = self._book_claims(ctx)
            source_rows = [r for c in ctx.rows for r in ctx.rows[c]]
            label = "Whole book" if b.max_chapter >= ctx.total_chapters else f"Chapters 1-{b.max_chapter}"
        elif lvl == "delta":
            raw = self.repo.load_reader_state(req.user_id, req.book_id)
            st = ReaderState.from_json(raw) if raw else ReaderState(req.user_id, req.book_id)
            sections_c, main, delta = self._delta(ctx, st, tgt if isinstance(tgt, int) else None)
            claims = main
        else:
            raise ValueError(lvl)

        issues = []
        if cfg.use_memory and claims and lvl != "delta":
            vocab = {w for rows in ctx.rows.values() for r in rows for w in re.findall(r"\b[A-Z][a-z]+\b", r["text"])}
            claims, issues = self.checker.check(claims, ctx.mem, vocab)

        if lvl == "delta":
            sections = {k: [c.text for c in v] for k, v in sections_c.items()}
            all_claims = [c for v in sections_c.values() for c in v]
        else:
            sections = assign_sections(claims, ctx.genre if cfg.use_genre else "general", ctx.scorer.g)
            all_claims = claims

        threads = [c["text"] for c in ctx.mem.open_conflicts()[:3]] if cfg.use_memory else []
        cards = (character_cards(ctx.mem) if (cfg.use_memory and ctx.intent in ("character", "study")) else [])

        # ---------------- write paragraphs ----------------
        paragraphs, writer_mode, writer_dropped = [], "none", []
        if write and lvl != "delta" and claims:
            src_words = sum(len(r["text"].split()) for r in source_rows)
            tw, npar = self.target_words(lvl, src_words)
            task = LEVEL_TASKS[lvl]
            if lvl == "book":
                task = task.format(end="the end" if b.max_chapter >= ctx.total_chapters
                                   else f"the end of chapter {b.max_chapter}")
            wr = self.write_claims(claims, ctx, task, label, tw, npar)
            paragraphs, writer_mode, writer_dropped = wr.paragraphs, wr.mode, wr.dropped
            meter.c[f"writer_{wr.mode}"] += 1

        if paragraphs:
            text = "\n\n".join(paragraphs)
        elif lvl == "delta" and delta and not delta.get("empty"):
            text = "\n\n".join(f"{k}: " + " ".join(v) for k, v in sections.items())
        else:
            text = " ".join(c.text for c in claims)

        if req.update_reader_state and cfg.use_memory:
            hi = ctx.boundary.max_chapter
            rel = [f"{h['pair'][0]}|{h['pair'][1]}:{h['type']}" for h in ctx.mem.relation_changes(0, hi)]
            state = ReaderState(req.user_id, req.book_id, list(range(1, hi + 1)), hi, list(ctx.mem.characters()), rel,
                                [e["event_id"] for e in ctx.mem.events()],
                                [c["sent_id"] for c in ctx.mem.open_conflicts()], hi)
            self.repo.save_reader_state(req.user_id, req.book_id, state.to_json())

        stats = {
            "densities": {k: round(v, 3) for k, v in ctx.D.items()},
            "tiers": {n.chapter: n.tier for n in nodes},
            "budgets": {n.chapter: n.budget for n in nodes},
            "chapter_sentences": {n.chapter: n.n_sentences for n in nodes},
            "requested_boundary": ctx.requested,
            "family": ctx.family,
            "genre_confidence": round(ctx.genre_info.confidence, 3),
            "genre_secondary": ctx.genre_info.secondary,
            "genre_method": ctx.genre_info.method,
            "intent": ctx.intent,
            "level": lvl,
            "writer_mode": writer_mode,
            "writer_dropped": writer_dropped,
        }

        return SummaryResult(req, b, ctx.genre, all_claims, text, sections, threads, cards, issues, delta, {}, 0.0,
                             0.0, stats, paragraphs, ctx.family)

    # =========================================================
    # CONVENIENCE
    # =========================================================

    def reader_state(self, user_id, book_id) -> ReaderState | None:
        raw = self.repo.load_reader_state(user_id, book_id)
        return ReaderState.from_json(raw) if raw else None