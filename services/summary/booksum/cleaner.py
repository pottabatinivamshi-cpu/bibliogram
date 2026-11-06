"""Front / back matter cleaner. Runs on the extracted PDF pages BEFORE parsing.

Removes
  * running headers / footers  (book title, author name, page numbers repeated on many pages)
  * front matter in the first 15% of pages: copyright, contents, dedication, title page, "praise for", "also by",
    "begin reading" ...
  * back matter in the last 15% of pages: acknowledgments, about the author, notes, bibliography, index,
    reading-group guide, "also by" ... (from the first such heading to the end of the book)
  * epigraphs: short quotations followed by an attribution such as "— SIGMUND FREUD, Introductory Lectures"
Keeps prologue, introduction, preface, foreword, epilogue and afterword: they are part of the book.

Pages are blanked, never deleted, so PDF page numbers stay correct for the page-by-page summary.
"""
from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field

FRONT_FRACTION = 0.15
BACK_FRACTION = 0.15

_COPYRIGHT = re.compile(
    r"©|\(c\)\s*\d{4}|\ball rights reserved\b|\bisbn\b|library of congress|cataloging[- ]in[- ]publication|"
    r"\bprinted in\b|\bfirst published\b|\bpublished by\b|this (?:book|e-?book) is a work of fiction|"
    r"\bis a work of fiction\b|any resemblance to actual persons|no part of this (?:book|publication)|"
    r"\bimprint of\b|\bediti?on\b.{0,30}\b\d{4}\b|for your personal use only|cover design", re.I)
_FRONT_HEAD = re.compile(
    r"^\s*(?:table of contents|contents|dedication|copyright(?: page)?|title page|also by\b.*|praise for\b.*|"
    r"begin reading|epigraph|about this (?:book|e-?book)|a note on\b.*|map(?:s)?|cast of characters|"
    r"list of (?:illustrations|figures|maps|tables))\s*$", re.I | re.M)
_BACK_HEAD = re.compile(
    r"^\s*(?:acknowledg(?:e)?ments?|about the authors?|about the publisher|also by\b.*|notes|endnotes|"
    r"bibliography|references|works cited|further reading|index|reading group guide|discussion questions|"
    r"a conversation with\b.*|newsletter|copyright|permissions|credits|glossary|appendix(?: [a-z0-9]+)?)\s*$",
    re.I | re.M)
_KEEP_HEAD = re.compile(r"^\s*(?:prologue|introduction|preface|foreword|epilogue|afterword)\b", re.I | re.M)
_HEADING_LINE = re.compile(r"^\s*(?:chapter|part|book|section)\s+[\w-]+.*$", re.I)
_PAGE_NUM_LINE = re.compile(r"^\s*(?:page\s*)?[\divxlc]{1,6}\s*$", re.I)
_TOC_LINE = re.compile(r"(?:\.{3,}|…|\s{2,})\s*\d{1,4}\s*$")
# "— SIGMUND FREUD, Introductory Lectures on Psychoanalysis"  /  "—William Shakespeare, The Winter’s Tale"
# the dash must start a line or follow the end of the quotation, and the attribution must end the line
_ATTRIB = re.compile(r"(?:^|(?<=[.!?\"”’]))[ \t]*[—–][ \t]*(?:[A-Z][A-Za-z.'’\-]+[ \t]+){0,3}[A-Z][A-Za-z.'’\-]+"
                     r"(?:[ \t]*,[ \t]*[^\n—–]{1,80})?[ \t]*(?=\n|$)", re.M)


@dataclass
class CleanReport:
    removed_pages: dict = field(default_factory=dict)   # page number -> reason
    header_lines: list = field(default_factory=list)
    epigraphs: int = 0

    def summary(self) -> str:
        if not (self.removed_pages or self.header_lines or self.epigraphs):
            return "nothing removed"
        parts = []
        by_reason: dict[str, list[int]] = {}
        for p, r in sorted(self.removed_pages.items()):
            by_reason.setdefault(r, []).append(p)
        for r, ps in by_reason.items():
            parts.append(f"{r} (p.{_ranges(ps)})")
        if self.header_lines:
            parts.append(f"{len(self.header_lines)} running header/footer line(s)")
        if self.epigraphs:
            parts.append(f"{self.epigraphs} epigraph(s)")
        return ", ".join(parts)


def _ranges(nums: list[int]) -> str:
    out, start, prev = [], nums[0], nums[0]
    for n in nums[1:] + [None]:
        if n is not None and n == prev + 1:
            prev = n
            continue
        out.append(f"{start}" if start == prev else f"{start}-{prev}")
        if n is not None:
            start = prev = n
    return ",".join(out)


def _norm_line(line: str) -> str:
    return re.sub(r"\d+", "#", line.strip().lower())


def _strip_running_lines(pages: list[str], rep: CleanReport) -> list[str]:
    """Lines that repeat at the top or bottom of many pages (title, author, page numbers)."""
    n = sum(1 for p in pages if p.strip())
    if n < 8:
        return pages
    edge = Counter()
    for p in pages:
        lines = [l for l in p.split("\n") if l.strip()]
        for l in set(lines[:2] + lines[-2:]):
            if len(l.split()) <= 10:
                edge[_norm_line(l)] += 1
    common = {k for k, c in edge.items() if c >= max(5, 0.3 * n)}
    rep.header_lines = sorted(common)
    out = []
    for p in pages:
        lines = p.split("\n")
        idx = [i for i, l in enumerate(lines) if l.strip()]
        drop = set()
        for i in idx[:2] + idx[-2:]:
            l = lines[i]
            if _norm_line(l) in common or _PAGE_NUM_LINE.match(l):
                drop.add(i)
        out.append("\n".join(l for i, l in enumerate(lines) if i not in drop))
    return out


def _is_toc_page(text: str) -> bool:
    lines = [l for l in text.split("\n") if l.strip()]
    if len(lines) < 4:
        return False
    heads = sum(1 for l in lines if _HEADING_LINE.match(l) or _TOC_LINE.search(l))
    words = len(text.split())
    # many heading lines and very little prose
    return heads / len(lines) >= 0.4 or (heads >= 6 and words / max(1, heads) < 12)


def _first_lines(text: str, k: int = 3) -> str:
    return "\n".join([l for l in text.split("\n") if l.strip()][:k])


def _strip_epigraphs(text: str, rep: CleanReport) -> str:
    """Short quotation + '— AUTHOR, Work' at the start of a chapter or part."""
    out, pos = [], 0
    for m in _ATTRIB.finditer(text):
        name = m.group(0)
        # attribution must look like a name: at least two capitalised words or an ALL-CAPS name
        if not (re.search(r"[A-Z]{3,}\s+[A-Z]{3,}", name) or len(re.findall(r"\b[A-Z][a-z]+", name)) >= 2):
            continue
        start = max(pos, m.start() - 400)
        window = text[start:m.start()].rstrip()
        # the quotation begins after the last line break before it (headings sit on their own lines)
        cut = window.rfind("\n")
        q_start = start + (cut + 1 if cut >= 0 else 0)
        quote = text[q_start:m.start()]
        if not quote.strip() or len(quote.split()) > 80:
            continue
        out.append(text[pos:q_start])
        pos = m.end()
        rep.epigraphs += 1
    out.append(text[pos:])
    return "".join(out)


def clean_pages(pages: list[str]) -> tuple[list[str], CleanReport]:
    rep = CleanReport()
    pages = _strip_running_lines(list(pages), rep)
    n = len(pages)
    front_end = max(6, int(n * FRONT_FRACTION))
    back_start = n - max(4, int(n * BACK_FRACTION))

    # ---- front matter ----
    for i in range(min(front_end, n)):
        t = pages[i]
        if not t.strip():
            continue
        words = len(t.split())
        reason = None
        if _is_toc_page(t):
            reason = "contents"
        elif _KEEP_HEAD.match(_first_lines(t, 1)):       # page starts with Prologue / Introduction / Preface ...
            continue
        elif _COPYRIGHT.search(t) and words < 450:
            reason = "copyright"
        elif _FRONT_HEAD.search(_first_lines(t)):
            reason = "front matter"
        elif words < 25 and not _HEADING_LINE.match(t.strip()):
            reason = "title/dedication page"
        if reason:
            rep.removed_pages[i + 1] = reason
            pages[i] = ""

    # ---- back matter: from the first back-matter heading in the last 15% to the end ----
    for i in range(max(back_start, 0), n):
        head = _first_lines(pages[i])
        if _BACK_HEAD.search(head) and not _KEEP_HEAD.match(_first_lines(pages[i], 1)):
            for j in range(i, n):
                if pages[j].strip():
                    m = _BACK_HEAD.search(_first_lines(pages[j]))
                    rep.removed_pages[j + 1] = (m.group(0).strip().lower() if m else "back matter")
                    pages[j] = ""
            break
        if _COPYRIGHT.search(pages[i]) and len(pages[i].split()) < 300:
            rep.removed_pages[i + 1] = "copyright"
            pages[i] = ""

    pages = [_strip_epigraphs(p, rep) if p.strip() else p for p in pages]
    return pages, rep