"""Document parser / segmenter: raw text -> chapters -> pages -> sections.  (PDF/EPUB: convert to text first,
e.g. pypdf / ebooklib; run booksum.cleaner on the PDF pages first to drop copyright / contents / index pages.)

Section detection:
  * chapter headings: "Chapter 1", "CHAPTER IV.", "Chapter One", "Chapter Twenty-Three" (own line); the same for
    "Letter 4" and "Stave One" (Gutenberg classics); a line holding only a Roman numeral ("XII.") counts as a
    chapter when the book has at least two of them
  * part headings: "Part One", "PART 2", "Book III", "Volume II". Chapters that restart in every part are kept and
    titled "Part Two · Chapter One"; a part with its own text before its first chapter becomes its own section.
    Every section carries "part" (the enclosing part title or None) so callers can build book parts
  * prologue, introduction, preface, foreword, epilogue, afterword
  * table-of-contents lines ("Chapter 3 .......... 41") and headings with no real text after them are ignored
  * a long opening before the first heading is kept as "Opening pages"
  * no headings at all -> ~3,000-word sections at paragraph boundaries
Sections are always numbered 1..N in reading order; the printed number stays in the title."""
from __future__ import annotations
import re
from .utils import split_sentences

_WORD_NUMS = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
    "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16, "seventeen": 17,
    "eighteen": 18, "nineteen": 19, "twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "sixty": 60,
    "seventy": 70, "eighty": 80, "ninety": 90, "hundred": 100,
}
_WORD_RX = "|".join(sorted(_WORD_NUMS, key=len, reverse=True))
CHAPTER_RE = re.compile(
    rf"^[ \t]*(?:#+[ \t]*)?(?:chapter|letter|stave)[ \t]+(\d+|[ivxlc]+|(?:{_WORD_RX})(?:[- ](?:{_WORD_RX}))?)\b[^\n]*$",
    re.I | re.M)
PART_RE = re.compile(
    rf"^[ \t]*(?:#+[ \t]*)?(?:part|book|volume)[ \t]+(\d+|[ivxlc]+|(?:{_WORD_RX})(?:[- ](?:{_WORD_RX}))?)\b[^\n]*$",
    re.I | re.M)
SPECIAL_RE = re.compile(r"^[ \t]*(?:#+[ \t]*)?(prologue|epilogue|introduction|preface|foreword|afterword)\b[^\n]*$",
                        re.I | re.M)
ROMAN_ONLY_RE = re.compile(r"^[ \t]*([IVXLC]+)\.?[ \t]*$", re.M)   # "XII." alone on its line
_ROMAN = {"i": 1, "v": 5, "x": 10, "l": 50, "c": 100}
MAX_TITLE_WORDS = 8           # a longer heading line is "Chapter One" + the first words of the text

MIN_CHAPTER_WORDS = 40        # anything shorter after a heading is a table-of-contents line, not a chapter
MIN_FRONT_WORDS = 300         # opening text before the first heading worth keeping (preface / introduction)
FALLBACK_SECTION_WORDS = 3000  # section size when the book has no chapter headings


def _num(tok: str) -> int:
    t = tok.lower()
    if t.isdigit():
        return int(t)
    if all(ch in _ROMAN for ch in t):
        tot, prev = 0, 0
        for ch in reversed(t):
            v = _ROMAN[ch]
            tot += -v if v < prev else v
            prev = max(prev, v)
        return tot
    return sum(_WORD_NUMS.get(w, 0) for w in re.split(r"[- ]", t))


def _words(t: str) -> int:
    return len(t.split())


def _is_toc_line(m: re.Match) -> bool:
    """'Chapter 3 The Lake ........ 41' / 'Chapter 3  The Lake   41' are contents entries, not headings."""
    line = m.group(0)
    rest = line[m.end(1) - m.start(0):].strip()
    return bool(re.search(r"\.{3,}|…|·{2,}", line) or re.search(r"\S\s+\d{1,4}$", rest))


def _split_without_headings(text: str, size: int = FALLBACK_SECTION_WORDS) -> list[dict]:
    """Paragraph-aligned sections of ~size words (falls back to sentences when there are no blank lines)."""
    paras = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    if len(paras) <= 1:
        paras = split_sentences(text)
    out, cur, n = [], [], 0
    for p in paras:
        w = _words(p)
        if cur and n + w > size:
            out.append(cur)
            cur, n = [], 0
        cur.append(p)
        n += w
    if cur:
        if out and n < size * 0.3:      # tiny tail -> merge into the previous section
            out[-1] += cur
        else:
            out.append(cur)
    return [{"number": i, "title": f"Section {i}", "text": "\n\n".join(block)} for i, block in enumerate(out, start=1)]


def _heading(m: re.Match, kind: str, text: str) -> tuple[str, int]:
    """(display title, index where the section text starts)"""
    line = m.group(0)
    if kind == "special":
        key, rest_start = m.group(1).title(), m.end(1)
        base = key
    else:
        key = "Chapter" if kind == "roman" else line.strip(" #\t").split()[0].title()
        rest_start = m.end(1)
        base = f"{key} {m.group(1).title() if not m.group(1).isdigit() else m.group(1)}"
        if re.fullmatch(r"[ivxlc]+", m.group(1), re.I):
            base = f"{key} {m.group(1).upper()}"
    rest = text[rest_start:m.end()].strip(" \t:.-–—")
    if rest.isupper():                                  # "STAVE I:  MARLEY'S GHOST" -> "Stave I: Marley's Ghost"
        rest = " ".join(w.capitalize() for w in rest.split())
    if rest and len(rest.split()) <= MAX_TITLE_WORDS and not re.search(r"[.!?]$", rest):
        return f"{base}: {rest[:1].upper() + rest[1:]}", m.end()
    return base, (rest_start if rest else m.end())


def parse_raw_text(text: str) -> list[dict]:
    text = text.strip()
    found = []
    romans = list(ROMAN_ONLY_RE.finditer(text))
    taken = {m.start() for rx in (CHAPTER_RE, PART_RE) for m in rx.finditer(text)}
    for kind, rx in (("chapter", CHAPTER_RE), ("part", PART_RE), ("special", SPECIAL_RE), ("roman", ROMAN_ONLY_RE)):
        if kind == "roman" and len(romans) < 2:
            continue
        for m in rx.finditer(text):
            if kind == "roman" and m.start() in taken:
                continue
            if kind != "special" and _is_toc_line(m):
                continue
            if kind == "special" and len(m.group(0).split()) > 6:
                continue
            found.append((m.start(), kind, m))
    found.sort(key=lambda x: x[0])

    out, part = [], None
    orphan = []                                       # text under headings too short to be sections
    for i, (start, kind, m) in enumerate(found):
        end = found[i + 1][0] if i + 1 < len(found) else len(text)
        title, body_start = _heading(m, kind, text)
        body = text[body_start:end].strip()
        if kind == "part":
            part = title
        if _words(body) < MIN_CHAPTER_WORDS:
            # a contents entry or a part label (almost no text) - or a very short real section: its text is never
            # thrown away, it joins the previous section (or the next one if nothing came before)
            if body:
                if out:
                    out[-1]["text"] += "\n\n" + body
                else:
                    orphan.append(body)
            continue
        full = f"{part} · {title}" if (part and kind in ("chapter", "roman")) else title
        entry = {"title": full, "part": part, "text": ("\n\n".join(orphan + [body]) if orphan and not out else body)}
        orphan = [] if not out else orphan
        if kind in ("chapter", "roman"):
            entry["printed_number"] = _num(m.group(1))
        out.append(entry)

    if not out:
        return _split_without_headings(text)

    front = text[:found[0][0]].strip()               # text before the very first heading (orphans cover the rest)
    if _words(front) >= MIN_FRONT_WORDS:
        out.insert(0, {"title": "Opening pages", "text": front})
    for n, ch in enumerate(out, start=1):
        ch["number"] = n
    return out


def paginate(sentences: list[str], page_words: int) -> list[list[str]]:
    pages, cur, n = [], [], 0
    for s in sentences:
        w = len(s.split())
        if cur and n + w > page_words:
            pages.append(cur)
            cur, n = [], 0
        cur.append(s)
        n += w
    if cur:
        pages.append(cur)
    return pages


def segment_book(chapters: list[dict], page_words: int = 55, pages_per_section: int = 2) -> list[dict]:
    """Each chapter starts on a new page (global page numbers).  Returns chapters with 'pages' and page ranges."""
    page_no, out = 1, []
    for ch in chapters:
        pages = paginate(split_sentences(ch["text"]), page_words)
        out.append({**ch, "pages": [{"page": page_no + i, "section": i // pages_per_section, "sentences": p}
                                    for i, p in enumerate(pages)],
                    "start_page": page_no, "end_page": page_no + len(pages) - 1})
        page_no += len(pages)
    return out