"""Project Gutenberg plain-text books -> clean chapters + book metadata.

    read_gutenberg(path)          utf-8-sig, errors="replace", \\r\\n -> \\n
    parse_header(text)            Title / Author / Language / Release Date / eBook number from the PG header
    strip_boilerplate(text)       keep only what lies between the START and END markers (new and old variants)
    clean_body(text)              drop [Illustration: ...], [Footnote N: ...], transcriber's notes, "Produced by"
    remove_front_lists(text)      cut CONTENTS / LIST OF ILLUSTRATIONS blocks, returning the TOC entries
    split_chapters(body, toc)     the book's own TOC first, booksum.parser as the fallback
    unwrap(text)                  hard-wrapped lines -> one line per paragraph, blank lines kept as breaks
    load_gutenberg_book(path)     all of the above -> {"meta": {...}, "chapters": [...], "text": str, "report": {...}}

Chapters come back numbered 1..N in reading order with a display title. Headings nested under a PART / BOOK /
VOLUME become book parts: meta["parts"] = [[first_chapter, last_chapter], ...] covering every chapter."""
from __future__ import annotations

import re
from pathlib import Path

from .parser import MIN_CHAPTER_WORDS, MIN_FRONT_WORDS, parse_raw_text

# ---------------------------------------------------------------------------------------------------------------
# reading + boilerplate
# ---------------------------------------------------------------------------------------------------------------
START_RES = [
    re.compile(r"^[ \t]*\*{3}[ \t]*START OF (?:THE|THIS) PROJECT GUTENBERG E-?BOOK[^\n]*$", re.I | re.M),
    re.compile(r"^[ \t]*\*+[ \t]*END\*?[ \t]*THE SMALL PRINT[^\n]*$", re.I | re.M),
    re.compile(r"^[ \t]*\*{3}[ \t]*START OF THE PROJECT GUTENBERG[^\n]*$", re.I | re.M),
]
END_RES = [
    re.compile(r"^[ \t]*\*{3}[ \t]*END OF (?:THE|THIS) PROJECT GUTENBERG E-?BOOK[^\n]*$", re.I | re.M),
    re.compile(r"^[ \t]*End of (?:the )?Project Gutenberg'?s?[ \t]+(?:E-?Book|E-?text|Etext|[^\n]*)$", re.I | re.M),
    re.compile(r"^[ \t]*\*{3}[ \t]*END OF THE PROJECT GUTENBERG[^\n]*$", re.I | re.M),
]

LANG_CODES = {
    "english": "en", "french": "fr", "german": "de", "spanish": "es", "italian": "it", "portuguese": "pt",
    "dutch": "nl", "finnish": "fi", "latin": "la", "swedish": "sv", "danish": "da", "norwegian": "no",
    "russian": "ru", "chinese": "zh", "greek": "el", "polish": "pl", "hungarian": "hu", "esperanto": "eo",
}


def read_gutenberg(path: str | Path) -> str:
    raw = Path(path).read_text(encoding="utf-8-sig", errors="replace")
    return raw.replace("\r\n", "\n").replace("\r", "\n")


def _field(header: str, name: str) -> str:
    """'Title: Foo' plus indented continuation lines ('Title: Frankenstein;\\n        or, ...')."""
    m = re.search(rf"^[ \t]*{name}[ \t]*:[ \t]*(.*(?:\n[ \t]+\S.*)*)", header, re.I | re.M)
    return " ".join(m.group(1).split()) if m else ""


def parse_header(text: str) -> dict:
    """Metadata from the Project Gutenberg header. Missing fields come back as ''."""
    start = _start_index(text)
    header = text[:start] if start else text[:6000]
    title = _field(header, "Title")
    author = _field(header, "Author")
    language = _field(header, "Language")
    release = _field(header, "Release Date").split("Most recently updated")[0].strip()
    m = re.search(r"\[\s*E-?Book\s*#\s*(\d+)\s*\]", header, re.I) or re.search(r"E-?Book\s*#\s*(\d+)", header, re.I) \
        or re.search(r"gutenberg\.org/ebooks/(\d+)", header, re.I)
    gid = m.group(1) if m else ""
    release = re.sub(r"\s*\[\s*E-?Book\s*#\s*\d+\s*\]", "", release, flags=re.I).strip()
    if not title:   # old files: "The Project Gutenberg EBook of Emma, by Jane Austen"
        m = re.search(r"Project Gutenberg'?s?\s+E-?(?:Book|text)\s+of\s+(.+?)(?:,\s+by\s+(.+?))?\s*$", header,
                      re.I | re.M)
        if m:
            title = m.group(1).strip()
            author = author or (m.group(2) or "").strip()
    return {"title": title, "author": author, "language_name": language,
            "language": LANG_CODES.get(language.split()[0].lower().strip(",;"), language.lower()) if language else "en",
            "release_date": release, "gutenberg_id": gid}


def _start_index(text: str) -> int:
    """End of the last start marker found before the end marker (0 when the file has none)."""
    end = _end_index(text, 0)
    best = 0
    for rx in START_RES:
        for m in rx.finditer(text):
            if m.end() <= end:
                best = max(best, m.end())
    return best


def _end_index(text: str, start: int) -> int:
    hits = [m.start() for rx in END_RES for m in rx.finditer(text, start)]
    return min(hits) if hits else len(text)


def strip_boilerplate(text: str) -> str:
    """Only the book: header, license and footer are dropped."""
    start = _start_index(text)
    return text[start:_end_index(text, start)].strip("\n")


# ---------------------------------------------------------------------------------------------------------------
# cleaning
# ---------------------------------------------------------------------------------------------------------------
HEADING_LINE_RE = re.compile(
    r"^\s*(?:(?:chapter|letter|stave|part|book|volume)\s+[\w-]+\b.*|[IVXLC]+\.?|"
    r"(?:prologue|epilogue|introduction|preface|foreword|afterword)\b.*|(?:table of )?contents\.?|"
    r"(?:list of )?illustrations\.?)\s*$", re.I)
_BRACKET_START = re.compile(r"\[\s*(illustration|footnote|sidenote|transcriber[’']?s?\s+notes?|note)\b", re.I)
_PRODUCED_RE = re.compile(r"^\s*(?:produced by|e-?text prepared by|transcribed (?:from|by)|this e-?(?:book|text) "
                          r"was (?:produced|prepared)|updated editions will replace|prepared by)\b", re.I)


def _matching_bracket(text: str, i: int, limit: int = 6000) -> int:
    """Index just past the ']' that closes text[i] == '[' (nested brackets allowed); -1 if none nearby."""
    depth = 0
    for j in range(i, min(len(text), i + limit)):
        if text[j] == "[":
            depth += 1
        elif text[j] == "]":
            depth -= 1
            if depth == 0:
                return j + 1
    return -1


def _remove_bracket_blocks(text: str, report: dict) -> str:
    """[Illustration: ...], [Footnote 3: ...], [Sidenote: ...], [Transcriber's Note: ...] are removed. An
    illustration caption that is really a chapter heading ('[Illustration: ... Chapter I.]') keeps the heading."""
    out, pos = [], 0
    for m in _BRACKET_START.finditer(text):
        if m.start() < pos:
            continue
        end = _matching_bracket(text, m.start())
        if end == -1:
            continue
        out.append(text[pos:m.start()])
        inner = text[m.end():end - 1]
        kind = m.group(1).lower().split()[0]
        report[kind] = report.get(kind, 0) + 1
        if kind == "illustration":
            lines = [ln.strip(" :·") for ln in inner.split("\n") if ln.strip(" :·")]
            if lines and HEADING_LINE_RE.match(lines[-1]) and not re.search(r"copyright", lines[-1], re.I):
                out.append("\n\n" + lines[-1] + "\n\n")
        pos = end
    out.append(text[pos:])
    return "".join(out)


def _paragraphs(text: str) -> list[str]:
    return re.split(r"\n[ \t]*\n", text)


def clean_body(text: str, report: dict | None = None) -> str:
    report = {} if report is None else report
    text = _remove_bracket_blocks(text, report)
    text = re.sub(r"\[(?:\d{1,3}|[A-Z])\]", "", text)                       # footnote anchors [1] [A]
    paras = _paragraphs(text)
    keep, drop_notes = [], False
    for i, p in enumerate(paras):
        s = p.strip()
        head = s.split("\n", 1)[0]
        if i < 40 and _PRODUCED_RE.match(head):
            report["produced_by"] = report.get("produced_by", 0) + 1
            continue
        if re.match(r"^\s*transcriber[’']?s?\s+notes?\b", head, re.I):
            report["transcriber"] = report.get("transcriber", 0) + 1
            # a bare "TRANSCRIBER'S NOTES" heading near the end: everything after it is the notes
            drop_notes = len(s.split()) <= 4 and i > len(paras) * 0.9
            continue
        if drop_notes:
            continue
        keep.append(p)
    return "\n\n".join(keep)


def unwrap(text: str) -> str:
    """Lines inside a paragraph become one line; blank lines stay as paragraph breaks. _italics_ lose their marks."""
    paras = []
    for p in _paragraphs(text):
        line = " ".join(p.split())
        if line:
            line = re.sub(r"(?<!\w)_(\S(?:.*?\S)?)_(?!\w)", r"\1", line)
            paras.append(line.replace("_", " ").replace("  ", " ").strip())
    return "\n\n".join(paras)


# ---------------------------------------------------------------------------------------------------------------
# table of contents + front-matter lists
# ---------------------------------------------------------------------------------------------------------------
TOC_HEAD_RE = re.compile(r"^\s*(?:table\s+of\s+)?contents?\.?\s*:?\s*$", re.I)
LIST_HEAD_RE = re.compile(r"^\s*(?:list\s+of\s+)?(?:illustrations|plates|figures)\.?\s*$", re.I)
_PAGE_REF = re.compile(r"(?:[ \t]{2,}|\t|[ \t]*\.{2,}[ \t]*|[ \t]*…[ \t]*)(?:\d+|[ivxlc]+)[ \t]*$")

_NUM_WORDS = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
    "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16, "seventeen": 17,
    "eighteen": 18, "nineteen": 19, "twenty": 20,
    "first": 1, "second": 2, "third": 3, "fourth": 4, "fifth": 5, "sixth": 6, "seventh": 7, "eighth": 8,
    "ninth": 9, "tenth": 10, "eleventh": 11, "twelfth": 12,
}
_KINDS = ("chapter", "letter", "stave", "part", "book", "volume")
PART_KINDS = ("part", "book", "volume")
_SIG_RE = re.compile(
    rf"^\s*(?:(?P<kind>{'|'.join(_KINDS)})\s+(?:the\s+)?)?(?P<num>\d+|[ivxlc]+|{'|'.join(_NUM_WORDS)})\b[.:]?\s*"
    r"(?:[-–—:.]+\s*)?(?P<rest>.*)$", re.I)
_SPECIAL = ("prologue", "epilogue", "introduction", "preface", "foreword", "afterword", "first epilogue",
            "second epilogue", "conclusion", "postscript")


def _roman(t: str) -> int:
    vals = {"i": 1, "v": 5, "x": 10, "l": 50, "c": 100}
    tot, prev = 0, 0
    for ch in reversed(t.lower()):
        v = vals[ch]
        tot += -v if v < prev else v
        prev = max(prev, v)
    return tot


def _norm(s: str) -> str:
    s = s.lower().replace("’", "'").replace("_", " ")
    s = re.sub(r"[^a-z0-9' ]+", " ", s)
    return " ".join(s.split())


def signature(line: str) -> tuple[str, int, str] | None:
    """('chapter', 3, 'the lake') for 'CHAPTER III. The Lake'; ('', 12, 'title') for 'XII. Title'; None otherwise."""
    m = _SIG_RE.match(line.strip())
    if not m:
        return None
    kind, num, rest = (m.group("kind") or "").lower(), m.group("num").lower(), m.group("rest")
    if not kind and not re.fullmatch(r"[ivxlc]+|\d+", num):
        return None                       # "One morning..." is not a heading
    if not kind and num.isdigit() and not re.match(r"^\s*\d+\s*[.:]", line):
        return None                       # bare "12 apples" is not a heading
    if num.isdigit():
        n = int(num)
    elif re.fullmatch(r"[ivxlc]+", num):
        if not kind and num != num.lower() and line.strip()[: len(num)] != num.upper():
            return None
        n = _roman(num)
    else:
        n = _NUM_WORDS[num]
    return kind, n, _norm(rest)


def _strip_page_ref(line: str) -> str:
    return _PAGE_REF.sub("", line.rstrip()).strip()


def _is_prose_group(lines: list[str]) -> bool:
    """Running text, not a list: enough words, few page references or numbered headings, and either several long
    lines or a short paragraph that ends a sentence."""
    lines = [l for l in lines if l.strip()]
    words = sum(len(l.split()) for l in lines)
    refs = sum(1 for l in lines if _PAGE_REF.search(l))
    sigs = sum(1 for l in lines if signature(l))
    if words < 12 or refs * 2 >= len(lines) or sigs * 2 >= len(lines):
        return False
    long_lines = sum(1 for l in lines if len(l.strip()) >= 45)
    ends_sentence = bool(re.search(r"[a-z][.!?][”\"’')]?\s*$", lines[-1].strip()))
    return (words >= 25 and long_lines >= 2) or (long_lines >= 1 and ends_sentence)


def _same_heading(entry: str, line: str) -> bool:
    """A body line that repeats a TOC entry (used to find where the TOC ends)."""
    a, b = _norm(entry), _norm(line)
    if a and a == b:
        return True
    sa, sb = signature(entry), signature(line)
    return bool(sa and sb and sa[1] == sb[1] and (sa[0] == sb[0] or not sa[0] or not sb[0])
                and (not sa[2] or not sb[2] or sa[2] == sb[2]))


def _consume_list(lines: list[str], i: int, is_toc: bool) -> tuple[int, list[str]]:
    """lines[i] is a CONTENTS / ILLUSTRATIONS heading. Returns (index after the block, entry lines)."""
    j, entries, groups = i + 1, [], []
    n = len(lines)
    while j < n and j - i < 1500:
        if not lines[j].strip():
            j += 1
            continue
        k = j
        while k < n and lines[k].strip():
            k += 1
        group = lines[j:k]
        if TOC_HEAD_RE.match(group[0]) or LIST_HEAD_RE.match(group[0]):
            break                                             # the next front-matter list starts here
        if is_toc and entries and _same_heading(entries[0], group[0]):
            break                                             # the body repeats the first TOC entry
        if _is_prose_group(group):
            # the heading line(s) right above the prose belong to the body (e.g. "CHAPTER I." or "PREFACE")
            if groups and len(groups[-1][1]) <= 3 and HEADING_LINE_RE.match(groups[-1][1][0]):
                start, g = groups.pop()
                del entries[len(entries) - len(g):]
                return start, entries
            break
        groups.append((j, group))
        entries += [l for l in group if l.strip()]
        j = k
    return j, entries


def remove_front_lists(text: str, report: dict | None = None) -> tuple[str, list[str]]:
    """Cut CONTENTS and LIST OF ILLUSTRATIONS blocks from the first third of the book. Returns (text, toc entries)."""
    report = {} if report is None else report
    lines = text.split("\n")
    limit = max(200, len(lines) // 3)
    out, toc, i = [], [], 0
    while i < len(lines):
        line = lines[i]
        is_toc, is_list = bool(TOC_HEAD_RE.match(line)), bool(LIST_HEAD_RE.match(line))
        if i < limit and (is_toc or is_list):
            end, entries = _consume_list(lines, i, is_toc)
            if entries:
                if is_toc and not toc:
                    toc = [e for e in (_strip_page_ref(x) for x in entries)
                           if e and not re.fullmatch(r"(?i)page|chap\.?|chapter", e)]
                report["contents" if is_toc else "illustration_list"] = len(entries)
                i = end
                continue
        out.append(line)
        i += 1
    return "\n".join(out), toc


# ---------------------------------------------------------------------------------------------------------------
# chapters
# ---------------------------------------------------------------------------------------------------------------
def _words(t: str) -> int:
    return len(t.split())


def _pretty(entry: str) -> str:
    """'CHAPTER I.     Down the Rabbit-Hole' -> 'Chapter I: Down the Rabbit-Hole'."""
    e = " ".join(entry.split())
    m = re.match(rf"(?i)^({'|'.join(_KINDS)})\s+((?:the\s+)?[\w]+)\s*[.:]?\s*(?:[-–—:.]+\s*)?(.*)$", e)
    if m:
        kind, num, rest = m.group(1).title(), m.group(2), m.group(3).strip(" .")
        num = num.upper() if re.fullmatch(r"[ivxlc]+", num, re.I) else num.title()
        base = f"{kind} {num}"
    else:
        m = re.match(r"^([IVXLC]+|\d+)\s*[.:]\s*(.*)$", e)
        base, rest = (f"Chapter {m.group(1)}", m.group(2).strip(" .")) if m else ("", e.strip(" ."))
    if rest.isupper():
        rest = " ".join(w.capitalize() for w in rest.split())
    if base and rest:
        return f"{base}: {rest}"
    return base or rest


def _candidate_lines(lines: list[str]) -> list[int]:
    """Indexes of standalone short lines (blank line or start above) that could be headings."""
    out = []
    for i, l in enumerate(lines):
        s = l.strip()
        if s and len(s.split()) <= 14 and (i == 0 or not lines[i - 1].strip()):
            out.append(i)
    return out


def _entry_matches(entry: str, line: str, next_line: str) -> bool:
    a, b = _norm(entry), _norm(line)
    if not a or not b:
        return False
    if a == b or a == _norm(line + " " + next_line):
        return True
    se, sl = signature(entry), signature(line)
    if se and sl and se[1] == sl[1] and (se[0] == sl[0] or not se[0] or not sl[0]):
        if not se[2]:
            return True                                   # entry is just "CHAPTER IV"
        if sl[2]:
            return sl[2] == se[2] or sl[2].startswith(se[2]) or se[2].startswith(sl[2])
        return _norm(next_line) == se[2] or _norm(next_line).startswith(se[2])
    if not se and len(a.split()) >= 2:                    # entry is a plain title ("A Scandal in Bohemia")
        return b == a or (sl is not None and sl[2] == a)
    return False


def _chapters_from_toc(body: str, toc: list[str]) -> tuple[list[dict], list] | None:
    """Locate every TOC entry in the body, in order. None when too few are found to trust the TOC."""
    lines = body.split("\n")
    cands = _candidate_lines(lines)
    hits, ci = [], 0
    for entry in toc:
        for k in range(ci, len(cands)):
            i = cands[k]
            nxt = next((lines[j] for j in range(i + 1, min(i + 4, len(lines))) if lines[j].strip()), "")
            if _entry_matches(entry, lines[i], nxt):
                skip = 1
                se, sl = signature(entry), signature(lines[i])
                if se and se[2] and sl and not sl[2] and _norm(nxt).startswith(se[2]):
                    skip = 2                              # "CHAPTER I." then the title on the next line
                hits.append((i, entry, skip))
                ci = k + 1
                break
    sig_entries = [e for e in toc if signature(e) or _norm(e) in _SPECIAL]
    chapter_hits = [h for h in hits if (signature(h[1]) or ("", 0, ""))[0] not in PART_KINDS]
    if len(chapter_hits) < 2 or len(hits) < 0.5 * max(len(sig_entries), 1) or len(hits) < 0.4 * len(toc):
        return None

    def line_offset(i):
        return sum(len(l) + 1 for l in lines[:i])

    marks = []
    for n, (i, entry, skip) in enumerate(hits):
        body_start = i + skip
        if skip == 2:   # skip the blank lines between "CHAPTER I." and its title too
            body_start = next(j for j in range(i + 1, len(lines)) if lines[j].strip()) + 1
        marks.append((i, body_start, entry))
    out, part, orphan = [], None, []
    front = "\n".join(lines[:marks[0][0]]).strip()
    for n, (i, start, entry) in enumerate(marks):
        end = marks[n + 1][0] if n + 1 < len(marks) else len(lines)
        text = "\n".join(lines[start:end]).strip()
        sig = signature(entry)
        title = _pretty(entry)
        is_part = bool(sig and sig[0] in PART_KINDS)
        if is_part:
            part = title
        if _words(text) < MIN_CHAPTER_WORDS:
            if text:
                if out:
                    out[-1]["text"] += "\n\n" + text
                else:
                    orphan.append(text)
            continue
        full = f"{part} · {title}" if (part and not is_part) else title
        out.append({"title": full, "part": part, "text": "\n\n".join(orphan + [text]) if orphan else text})
        orphan = []
    if len(out) < 2:
        return None
    if _words(front) >= MIN_FRONT_WORDS:
        out.insert(0, {"title": "Opening pages", "part": None, "text": front})
    return out, hits


def book_parts(chapters: list[dict]) -> list[list[int]] | None:
    """[[first, last], ...] for each run of chapters sharing a part; ranges cover every chapter. None if < 2 parts."""
    starts = []
    for ch in chapters:
        p = ch.get("part")
        if p and (not starts or starts[-1][1] != p):
            starts.append((ch["number"], p))
    if len(starts) < 2:
        return None
    firsts = [1] + [s for s, _ in starts[1:]]
    lasts = [s - 1 for s, _ in starts[1:]] + [chapters[-1]["number"]]
    return [[a, b] for a, b in zip(firsts, lasts)]


def split_chapters(body: str, toc: list[str] | None = None) -> tuple[list[dict], str]:
    """(chapters, method). method is 'toc', 'headings' or 'sections' (3,000-word fallback)."""
    chapters, method = None, "toc"
    if toc:
        res = _chapters_from_toc(body, toc)
        chapters = res[0] if res else None
    if chapters is None:
        chapters = parse_raw_text(body)
        method = "sections" if chapters and chapters[0]["title"].startswith("Section ") else "headings"
    for n, ch in enumerate(chapters, start=1):
        ch["number"] = n
        ch["text"] = unwrap(ch["text"])
        ch.setdefault("part", None)
    return [c for c in chapters if c["text"].strip()], method


# ---------------------------------------------------------------------------------------------------------------
# one call
# ---------------------------------------------------------------------------------------------------------------
def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:80] or "book"


def gutenberg_book_id(meta: dict, fallback: str) -> str:
    slug = slugify(meta.get("title") or fallback)[:60].strip("-")
    return f"pg{meta['gutenberg_id']}-{slug}" if meta.get("gutenberg_id") else slug


def load_gutenberg_text(text: str, source_name: str = "book.txt") -> dict:
    """Clean a Gutenberg book given as a string (see module docstring for the steps)."""
    text = text.replace("\r\n", "\n").replace("\r", "\n").lstrip("﻿")
    meta = parse_header(text)
    report: dict = {}
    body = strip_boilerplate(text)
    report["boilerplate_chars"] = len(text) - len(body)
    body = clean_body(body, report)
    body, toc = remove_front_lists(body, report)
    chapters, method = split_chapters(body, toc)
    for n, ch in enumerate(chapters, start=1):
        ch["number"] = n
    stem = Path(source_name).stem
    meta["title"] = meta["title"] or stem
    meta["book_id"] = gutenberg_book_id(meta, stem)
    meta["parts"] = book_parts(chapters)
    meta["source"] = "gutenberg"
    meta["source_file"] = Path(source_name).name
    report.update(chapter_method=method, toc_entries=len(toc), chapters=len(chapters),
                  words=sum(_words(c["text"]) for c in chapters))
    return {"meta": meta, "chapters": chapters, "text": "\n\n".join(c["text"] for c in chapters), "report": report}


def load_gutenberg_book(path: str | Path) -> dict:
    return load_gutenberg_text(read_gutenberg(path), Path(path).name)
