"""Paragraph writer: turns selected evidence sentences into a readable, well-formatted prose summary.

    select (pipeline)  ->  write (LLM, golden-rule prompt)  ->  verify (every written sentence)  ->  format

* The prompt is built from the 10 golden rules, the family writing guide (fiction / religion / history / science /
  nonfiction), the genre's own guide (e.g. psychological thriller, Hindu epic) and the five-question checklist.
* Long inputs are written in stages: each slice of evidence becomes a short partial summary, and the partial summaries
  are then fused into the final text. No single call ever sees more than cfg.writer_max_input_words of notes.
* Every written sentence is checked against the evidence it was written from (golden rule 9):
    - enough of its content words must be supported by the closest evidence sentences,
    - every proper name must appear in the evidence or somewhere in the book; every number in the evidence,
    - in nonfiction / history / science / religion a sentence may not turn a hedged source ("may", "suggests")
      into a plain fact (golden rule 4). Fiction is exempt: "could", "seemed" are ordinary narration there,
    - evaluative words (masterpiece, brilliant ...) that are not in the source are rejected (golden rule 7).
  Unsupported sentences are dropped and the reasons are logged (every sentence with --debug). If too many are
  dropped, the section falls back to an extractive paragraph.
* The model talking about its task ("The user wants...", "First paragraph should...", "I need to be careful")
  is removed sentence by sentence, and an answer cut off mid-sentence loses its unfinished tail.
* Output is plain paragraphs: bullets, numbering, markdown and chatty preambles from the model are removed.
"""
from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field

import numpy as np  # pyright: ignore[reportMissingImports]

from .config import PipelineConfig
from .profiles import FAMILY_GUIDES, FIVE_QUESTIONS, GENRE_GUIDES, GOLDEN_RULES
from .utils import STOPWORDS, crude_stem, split_sentences, tokens

# ---------------------------------------------------------------------------------------------------------------------
# token normalisation for paraphrase checking (irregular verbs would otherwise never match: "fled" vs "flees")
# ---------------------------------------------------------------------------------------------------------------------
_IRREG = {
    "be": "was were is are been being", "begin": "began begun", "become": "became", "break": "broke broken",
    "bring": "brought", "build": "built", "buy": "bought", "catch": "caught", "choose": "chose chosen",
    "come": "came", "draw": "drew drawn", "drive": "drove driven", "fall": "fell fallen", "feel": "felt",
    "fight": "fought", "find": "found", "flee": "fled", "forgive": "forgave forgiven", "get": "got gotten",
    "give": "gave given", "go": "went gone", "grow": "grew grown", "have": "had has", "hide": "hid hidden",
    "hold": "held", "keep": "kept", "know": "knew known", "lead": "led", "leave": "left", "lose": "lost",
    "make": "made", "meet": "met", "pay": "paid", "rise": "rose risen", "run": "ran", "say": "said", "see": "saw seen",
    "seek": "sought", "sell": "sold", "send": "sent", "shoot": "shot", "speak": "spoke spoken", "spend": "spent",
    "stand": "stood", "steal": "stole stolen", "strike": "struck", "swear": "swore sworn", "take": "took taken",
    "teach": "taught", "tell": "told", "think": "thought", "throw": "threw thrown", "understand": "understood",
    "wake": "woke woken", "win": "won", "write": "wrote written", "die": "died dies dying", "lie": "lay lain lied",
    "seize": "seized seizes", "realize": "realized realised realise", "confess": "confessed",
}
_LEMMA: dict[str, str] = {}
for _base, _forms in _IRREG.items():
    for _f in _forms.split() + [_base, _base + "s", _base + "es", _base + "ing",
                                (_base[:-1] + "ing") if _base.endswith("e") else _base + "ing"]:
        _LEMMA[_f] = _base


def norm_tokens(text: str) -> set[str]:
    out = set()
    for w in tokens(text):
        w = _LEMMA.get(w, w)
        if w in STOPWORDS or len(w) <= 2:
            continue
        out.add(crude_stem(w))
    return out


_CAP = re.compile(r"\b[A-Z][a-zA-Z'\-]+\b")
# hedges that change the truth of a claim. ("could", "seemed" are ordinary narration in novels, so not listed.)
STRICT_HEDGE = re.compile(r"\b(?:may|might|perhaps|possibly|probably|likely|unlikely|suggests?|allegedly|reportedly|"
                          r"apparently|presumably|rumou?red|uncertain|unclear)\b", re.I)
HEDGE_FAMILIES = {"nonfiction", "science", "history", "religion"}
_NUMBER = re.compile(r"\b\d+(?:[.,]\d+)?\b")
_EVALUATIVE = re.compile(
    r"\b(?:masterpiece|masterful|brilliant(?:ly)?|compelling|gripping|captivating|riveting|beautifully|must-read|"
    r"page-turner|engaging|fascinating|thought-provoking|stunning|powerful|poignant|delightful|insightful|"
    r"remarkabl[ey]|excellent|superb|wonderful(?:ly)?|masterfully|expertly|skilfully|skillfully)\b", re.I)
_SENT_STARTERS = {
    "The", "A", "An", "He", "She", "It", "They", "We", "I", "In", "On", "At", "By", "For", "With", "From", "As", "But",
    "And", "Or", "If", "So", "Then", "There", "Here", "When", "Where", "While", "After", "Before", "During", "This",
    "That", "These", "Those", "His", "Her", "Their", "Its", "Our", "Meanwhile", "However", "Later", "Eventually",
    "Finally", "Soon", "Although", "Though", "Because", "Since", "Once", "Despite", "Instead", "Together", "Both",
    "Neither", "Throughout", "Over", "Under", "Through", "Following", "Ultimately", "Afterward", "Afterwards",
    "Overall", "Still", "Yet", "Even", "Only", "Each", "Every", "Some", "Many", "Most", "Not", "No", "To", "Using",
    "According", "One", "Two", "Three", "First", "Second", "Third", "Next", "Also", "Both", "Unlike", "Like",
    "Chapter", "Part", "Book", "Page", "Mr", "Mrs", "Ms", "Dr", "Sir", "Lady", "Lord", "Inspector", "Professor",
}
_PREAMBLE = re.compile(
    r"^(?:here(?:'s| is)\b.*?:|sure[,!.].*?$|certainly[,!.].*?$|summary\s*:|\*\*?summary\*?\*?\s*:?|"
    r"(?:chapter|page)\s+\w+\s+summary\s*:)\s*", re.I | re.M)
_GENERIC = re.compile(
    r"^(?:in (?:this|the) (?:chapter|page|section|passage|excerpt|book),?\s+(?:the (?:author|text|narrative) )?"
    r"(?:we (?:see|learn) that\s+)?)|^(?:overall|in summary|in conclusion|to sum up|all in all),\s*", re.I)


# the model describing its own task / reasoning instead of summarising (thinking models leak this)
_META = re.compile(
    r"\b(?:the user(?:'s)?|source notes?|(?:these|the|my) notes|the (?:summary|task|instructions?|prompt)|"
    r"(?:first|second|third|fourth|final|last|next|this|each|one) paragraph|paragraphs? (?:should|must|of)|"
    r"golden rules?|word (?:count|limit)|\d+\s*words|"
    r"I (?:need|should|must|will|'ll|am going|'m going|have to|think|see|notice|can)|let me|let's|"
    r"hmm+|time to (?:write|draft|start)|start drafting|(?:who|which|that) (?:seems|appears) to be)\b|"
    r"^(?:okay|ok|alright|wait|so|now|first|next|also),", re.I)
# epigraph / diary furniture that the extractive fallback must never print
_FURNITURE = re.compile(r"[—–-]\s*[A-Z][A-Z .'\-]{4,}\b|\b[A-Z][A-Z]{3,} \d{1,2}\b|^\s*[A-Z][a-z]+ [A-Z][a-z]+['’]s Diary\b")


@dataclass
class Evidence:
    text: str
    chapter: int = 0
    page: int = 0
    sent_id: int | None = None


@dataclass
class WriteResult:
    paragraphs: list[str]
    mode: str                                 # llm | llm-staged | extractive | empty
    sentences: list[dict] = field(default_factory=list)   # [{text, chapter, page, support}]
    dropped: list[dict] = field(default_factory=list)     # [{text, reason}]

    @property
    def text(self) -> str:
        return "\n\n".join(self.paragraphs)


class SummaryWriter:
    def __init__(self, generator, embedder, cfg: PipelineConfig | None = None, log=print, debug: bool = False):
        self.gen = generator
        self.emb = embedder
        self.cfg = cfg or PipelineConfig()
        self.log = log
        self.debug = debug              # True: print every rejected sentence with the reason
        self._known: set[str] = set()   # lower-cased names that occur anywhere in the (spoiler-bounded) book
        self._family = "general"

    @property
    def can_write(self) -> bool:
        return bool(getattr(self.gen, "can_write", False))

    # =================================================================================================================
    # PUBLIC
    # =================================================================================================================
    def write(self, evidence: list[Evidence], task: str, *, title: str = "", genre: str = "general",
              family: str = "general", section_label: str = "", people_notes: str = "", boundary_note: str = "",
              target_words: int = 150, n_paragraphs: int = 1, extra_support: list[str] | None = None,
              known_names: set[str] | None = None) -> WriteResult:
        evidence = self._dedupe([e for e in evidence if e.text and e.text.strip()])
        self._known = {n.lower() for n in (known_names or set())}
        self._family = family
        if not evidence:
            return WriteResult([], "empty")

        if not self.can_write:
            return self._extractive(evidence, target_words, n_paragraphs)

        support_pool = [e.text for e in evidence] + [s for s in (extra_support or []) if s]
        if people_notes:
            support_pool.append(people_notes)

        words = sum(len(e.text.split()) for e in evidence)
        cap = self.cfg.writer_max_stages * self.cfg.writer_max_input_words
        if self.cfg.writer_max_stages and words > cap:
            evidence = self._thin(evidence, int(cap * 0.95))
            self.log(f"    ⚡ {words} words of notes thinned to {sum(len(e.text.split()) for e in evidence)} "
                     f"(max {self.cfg.writer_max_stages} stages)", flush=True)
            words = sum(len(e.text.split()) for e in evidence)
        try:
            if words > self.cfg.writer_max_input_words:
                raw, mode = self._staged(evidence, task, title, genre, family, section_label, people_notes,
                                         boundary_note, target_words, n_paragraphs), "llm-staged"
            else:
                raw, mode = self._call(evidence, task, title, genre, family, section_label, people_notes,
                                       boundary_note, target_words, n_paragraphs), "llm"
        except Exception as e:  # model failure must never kill the run
            self.log(f"    ⚠️ writer error ({e}); using extractive fallback", flush=True)
            return self._extractive(evidence, target_words, n_paragraphs)

        paras = self._clean(raw)
        kept_paras, kept, dropped = self._verify(paras, support_pool, evidence)
        n_written = len(kept) + len(dropped)
        kept_words = sum(len(s["text"].split()) for s in kept)
        if n_written == 0 or len(kept) / n_written < self.cfg.writer_min_keep_ratio or kept_words < 0.3 * target_words:
            self.log(f"    ⚠️ only {len(kept)}/{n_written} written sentences verified; extractive fallback"
                     + self._why(dropped), flush=True)
            if n_written == 0:
                self.log(f"    ⚠️ the model returned no usable text. Raw output starts: {raw[:200]!r}", flush=True)
            self._debug_dump(dropped)
            res = self._extractive(evidence, target_words, n_paragraphs)
            res.dropped = dropped
            return res
        if dropped:
            self.log(f"    🧹 dropped {len(dropped)} unsupported sentence(s)" + self._why(dropped), flush=True)
            self._debug_dump(dropped)
        return WriteResult(self._balance(kept_paras, n_paragraphs), mode, kept, dropped)

    @staticmethod
    def _why(dropped: list[dict]) -> str:
        if not dropped:
            return ""
        kinds = Counter(re.sub(r"\s*['(].*$|\s+[\d.]+$", "", d["reason"]) for d in dropped)
        return " (" + ", ".join(f"{k} x{v}" for k, v in kinds.most_common()) + ")"

    def _debug_dump(self, dropped: list[dict]) -> None:
        if self.debug:
            for d in dropped:
                self.log(f"       ✗ [{d['reason']}] {d['text'][:160]}", flush=True)

    # =================================================================================================================
    # PROMPTS
    # =================================================================================================================
    def _system(self, family: str, genre: str = "") -> str:
        tense = ("Write in the past tense." if family == "history"
                 else "Write in the present tense, as summaries usually are.")
        narrator = ("If the story is told in the first person ('I'), name the narrator only if the PEOPLE list or the "
                    "notes say who the narrator is; otherwise call them 'the narrator'. Never guess who someone is "
                    "and never write 'appears to be' or 'seems to be' about a person's identity.\n"
                    if family in ("fiction", "general") else "")
        return (
            "You are a careful, objective book summarizer. You only use facts given in the SOURCE NOTES.\n\n"
            f"GOLDEN RULES\n{GOLDEN_RULES}\n\n"
            f"GENRE RULES\n{FAMILY_GUIDES.get(family, FAMILY_GUIDES['general'])}\n"
            + (f"{GENRE_GUIDES[genre]}\n" if genre in GENRE_GUIDES else "") + "\n"
            f"CHECKLIST\n{FIVE_QUESTIONS}\n\n"
            "OUTPUT FORMAT\n"
            "Plain prose paragraphs only. No bullet points, no numbered lists, no headings, no markdown, no title, "
            "no introduction such as 'Here is a summary'. Separate paragraphs with one blank line. "
            "Do not mention the 'notes', 'source notes' or 'the text'. Never talk about the task, the user, the "
            "paragraphs or your plan: write only the summary itself. Keep character and place names exactly as "
            f"spelled in the notes. {tense}\n{narrator}"
        ).rstrip()

    def _user(self, notes: list[Evidence], task: str, title: str, genre: str, section_label: str,
              people_notes: str, boundary_note: str, target_words: int, n_paragraphs: int) -> str:
        lines = []
        if title:
            lines.append(f"BOOK: {title} (genre: {genre})")
        if section_label:
            lines.append(f"SECTION: {section_label}")
        if boundary_note:
            lines.append(f"SPOILER BOUNDARY: {boundary_note}")
        if people_notes:
            lines.append(f"PEOPLE (from the book's character index):\n{people_notes}")
        lines.append("SOURCE NOTES (in reading order):")
        for e in notes:
            tag = f"[ch.{e.chapter}" + (f" p.{e.page}" if e.page else "") + "] " if e.chapter else ""
            lines.append(f"{tag}{e.text}")
        para = "one paragraph" if n_paragraphs == 1 else f"{n_paragraphs} paragraphs"
        lines.append(f"\nTASK: {task}\nWrite {para}, about {target_words} words in total.")
        return "\n".join(lines)

    def _call(self, notes, task, title, genre, family, section_label, people_notes, boundary_note,
              target_words, n_paragraphs) -> str:
        user = self._user(notes, task, title, genre, section_label, people_notes, boundary_note,
                          target_words, n_paragraphs)
        max_new = int(target_words * 1.9) + 80
        return self.gen.chat(self._system(family, genre), user, max_new_tokens=max_new,
                             temperature=self.cfg.writer_temperature) or ""

    def _staged(self, evidence, task, title, genre, family, section_label, people_notes, boundary_note,
                target_words, n_paragraphs) -> str:
        """Map-reduce: summarise each slice, verify it, then fuse the partial summaries."""
        slices, cur, n = [], [], 0
        for e in evidence:
            w = len(e.text.split())
            if cur and n + w > self.cfg.writer_max_input_words:
                slices.append(cur)
                cur, n = [], 0
            cur.append(e)
            n += w
        if cur:
            slices.append(cur)

        partial: list[Evidence] = []
        for i, sl in enumerate(slices, start=1):
            sl_words = sum(len(e.text.split()) for e in sl)
            per = int(max(40, min(1.4 * target_words / len(slices), 0.6 * sl_words, 160)))
            self.log(f"    ✍️  stage {i}/{len(slices)} ({sum(len(e.text.split()) for e in sl)} words of notes)", flush=True)
            raw = self._call(sl, "Summarize these notes faithfully, keeping the order of events or ideas and the "
                                 "cause-and-effect links.", title, genre, family,
                             f"{section_label} (part {i} of {len(slices)})", people_notes, boundary_note, per, 1)
            _, kept, _ = self._verify(self._clean(raw), [e.text for e in sl] + ([people_notes] if people_notes else []), sl)
            if kept:
                for s in kept:
                    partial.append(Evidence(s["text"], s["chapter"], s["page"]))
            else:  # nothing verified: keep the strongest original sentences of this slice
                partial += sl[: max(2, len(sl) // 4)]
        self.log(f"    🧵 fusing {len(slices)} partial summaries", flush=True)
        return self._call(partial, task, title, genre, family, section_label, people_notes, boundary_note,
                          target_words, n_paragraphs)

    # =================================================================================================================
    # CLEAN + VERIFY
    # =================================================================================================================
    @staticmethod
    def _clean(raw: str) -> list[str]:
        raw = (raw or "").replace("\r", "").strip()
        if "</think>" in raw:
            raw = raw.rsplit("</think>", 1)[1].strip()
        if raw and not re.search(r"[.!?\"”’)]$", raw):          # cut off by the token limit: drop the fragment
            cut = max(raw.rfind(c) for c in ".!?”")
            raw = raw[:cut + 1] if cut > 0 else raw
        raw = re.sub(r"\*\*|__|`", "", raw)
        raw = _PREAMBLE.sub("", raw)
        paras = []
        for block in re.split(r"\n\s*\n", raw):
            lines = []
            for ln in block.split("\n"):
                ln = ln.strip()
                if not ln or re.match(r"^#{1,6}\s", ln) or re.match(r"^(?:note|disclaimer)\s*:", ln, re.I):
                    continue
                ln = re.sub(r"^(?:[-*•▪◦]|\d+[.)])\s+", "", ln)          # bullets / numbering -> prose
                if ln.endswith(":") and len(ln.split()) <= 6:            # stray heading like "Main events:"
                    continue
                if lines and not re.search(r"[.!?\"”]$", lines[-1]):
                    lines[-1] += "."
                lines.append(ln)
            text = " ".join(lines).strip()
            if text:
                paras.append(text)
        return paras

    def _support(self, sent: str, pool: list[str], pool_tok: list[set], pool_lower: str) -> tuple[bool, float, int, str]:
        st = norm_tokens(sent)
        # names and numbers must be grounded
        words = sent.split()
        second_cap = len(words) > 1 and words[1][:1].isupper() and not re.search(r"[,;:.!?]$", words[0])
        for m in _CAP.finditer(sent):
            w = re.sub(r"['’]s$", "", m.group(0))
            at_start = sent[:m.start()].strip(" \"“'‘(") == ""
            if at_start and not second_cap:
                continue          # sentence-initial capital: ordinary word unless it starts a multi-word name
            if w in _SENT_STARTERS:
                continue
            if w.lower() not in pool_lower and w.lower() not in self._known:
                return False, 0.0, -1, f"unknown name '{w}'"
        for num in _NUMBER.findall(sent):
            if num not in pool_lower:
                return False, 0.0, -1, f"unsupported number '{num}'"
        for m in _EVALUATIVE.finditer(sent):
            if m.group(0).lower() not in pool_lower:
                return False, 0.0, -1, f"opinion word '{m.group(0)}'"
        if not st:
            return True, 1.0, -1, ""
        overlaps = np.array([len(st & t) for t in pool_tok])
        top = np.argsort(-overlaps)[:5]
        union = set().union(*(pool_tok[i] for i in top)) if len(top) else set()
        sup = len(st & union) / len(st)
        best = int(top[0]) if len(top) else -1
        if sup < self.cfg.writer_support_threshold:
            return False, round(sup, 3), best, f"low support {sup:.2f}"
        if (self._family in HEDGE_FAMILIES and best >= 0 and STRICT_HEDGE.search(pool[best])
                and not STRICT_HEDGE.search(sent)):
            return False, round(sup, 3), best, "hedged source stated as fact"
        return True, round(sup, 3), best, ""

    def _verify(self, paras: list[str], pool: list[str], evidence: list[Evidence]):
        pool_tok = [norm_tokens(p) for p in pool]
        pool_lower = " ".join(pool).lower()
        kept_paras, kept, dropped = [], [], []
        for p in paras:
            ok_sents = []
            for s in split_sentences(p):
                s = _GENERIC.sub("", s).strip()
                if not s:
                    continue
                s = s[0].upper() + s[1:]
                if _META.search(s):
                    dropped.append({"text": s, "reason": "model talking about the task"})
                    continue
                ok, sup, best, why = self._support(s, pool, pool_tok, pool_lower)
                if ok:
                    ev = evidence[best] if 0 <= best < len(evidence) else None
                    kept.append({"text": s, "chapter": ev.chapter if ev else 0, "page": ev.page if ev else 0,
                                 "support": sup})
                    ok_sents.append(s)
                else:
                    dropped.append({"text": s, "reason": why})
            ok_sents = self._dedupe_sentences(ok_sents)
            if ok_sents:
                kept_paras.append(" ".join(ok_sents))
        return kept_paras, kept, dropped

    # =================================================================================================================
    # EXTRACTIVE FALLBACK + FORMATTING
    # =================================================================================================================
    def _extractive(self, evidence: list[Evidence], target_words: int, n_paragraphs: int) -> WriteResult:
        """No model (or model output failed verification): stitch the selected source sentences into paragraphs."""
        sents, n = [], 0
        for e in evidence:
            t = e.text.strip()
            if not t or _FURNITURE.search(t):
                continue
            t = t[0].upper() + t[1:]
            if not re.search(r"[.!?\"”']$", t):
                t += "."
            sents.append((t, e))
            n += len(t.split())
            if n >= target_words * 1.4:
                break
        if not sents:
            return WriteResult([], "empty")
        k = max(1, min(n_paragraphs, len(sents)))
        size = -(-len(sents) // k)
        paras = [" ".join(t for t, _ in sents[i:i + size]) for i in range(0, len(sents), size)]
        meta = [{"text": t, "chapter": e.chapter, "page": e.page, "support": 1.0} for t, e in sents]
        return WriteResult(paras, "extractive", meta)

    def _thin(self, evidence: list[Evidence], max_words: int) -> list[Evidence]:
        """Keep the most central sentences within max_words: first the best one of every chapter (so the whole book
        stays covered), then the rest by closeness to the centre of all the notes. Reading order is kept."""
        V = np.asarray(self.emb.encode([e.text for e in evidence]), dtype=np.float32)
        centre = V.mean(axis=0)
        centre /= (np.linalg.norm(centre) + 1e-9)
        score = V @ centre
        order = list(np.argsort(-score))
        chosen, used, seen_ch = set(), 0, set()
        for i in order:                                # pass 1: one per chapter
            ch = evidence[i].chapter
            if ch in seen_ch:
                continue
            w = len(evidence[i].text.split())
            if used + w > max_words:
                continue
            chosen.add(i)
            seen_ch.add(ch)
            used += w
        for i in order:                                # pass 2: fill by centrality
            if i in chosen:
                continue
            w = len(evidence[i].text.split())
            if used + w > max_words:
                continue
            chosen.add(i)
            used += w
        return [evidence[i] for i in sorted(chosen)]

    def _dedupe(self, evidence: list[Evidence]) -> list[Evidence]:
        seen, out = set(), []
        for e in evidence:
            key = re.sub(r"\W+", " ", e.text.lower()).strip()
            if key in seen:
                continue
            seen.add(key)
            out.append(e)
        if len(out) > 1:
            V = np.asarray(self.emb.encode([e.text for e in out]), dtype=np.float32)
            keep = []
            for i in range(len(out)):
                if all(float(V[i] @ V[j]) < 0.92 for j in keep):
                    keep.append(i)
            out = [out[i] for i in keep]
        return out

    def _dedupe_sentences(self, sents: list[str]) -> list[str]:
        if len(sents) < 2:
            return sents
        V = np.asarray(self.emb.encode(sents), dtype=np.float32)
        keep = []
        for i in range(len(sents)):
            if all(float(V[i] @ V[j]) < 0.85 for j in keep):
                keep.append(i)
        return [sents[i] for i in keep]

    @staticmethod
    def _balance(paras: list[str], n_paragraphs: int) -> list[str]:
        """Merge one-sentence scraps into neighbours and split very long paragraphs, so the layout looks deliberate."""
        out: list[str] = []
        for p in paras:
            if out and len(split_sentences(p)) == 1 and len(out) >= n_paragraphs:
                out[-1] += " " + p
            else:
                out.append(p)
        final = []
        for p in out:
            ss = split_sentences(p)
            if len(p.split()) > 190 and len(ss) >= 4:
                mid = len(ss) // 2
                final += [" ".join(ss[:mid]), " ".join(ss[mid:])]
            else:
                final.append(p)
        return final