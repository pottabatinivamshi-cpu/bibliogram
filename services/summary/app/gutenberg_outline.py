"""A book's short story outline from its Project Gutenberg page, stored as books.storyOutline.

Blurbs need to know what the whole book is about (the hero, the central conflict); the summary model's quick notes
are sentences picked from the text and often miss that. The summary service fetches the outline by itself the first
time a blurb needs it, so books added later need no extra step. data/scripts/07_fetch_story_outlines.py does the
same for every book at once.

    books.storyOutline   {text, source: "gutenberg", fetchedAt}          the outline was found
                         {text: "", source: "gutenberg", fetchedAt}      the page has none: not asked again for a while
"""
import html
import re
import urllib.request
from datetime import datetime, timedelta, timezone

USER_AGENT = "Bibliogram/0.1 (book reader student project)"
TIMEOUT_S = 15
ASK_AGAIN_AFTER = timedelta(days=30)  # pages without an outline may get one later


def outline_from_page(page: str) -> str | None:
    """The text of the page's summary block, without the reveal widget or the 'automatically generated' note."""
    m = re.search(r'<div class="summary-text-container">(.*?)</div>', page, re.S)
    if not m:
        return None
    block = re.sub(r"<label.*?</label>", " ", m.group(1), flags=re.S)
    block = re.sub(r"<!--.*?-->", " ", block, flags=re.S)
    text = html.unescape(re.sub(r"<[^>]+>", " ", block))
    text = re.sub(r"\(This is an automatically generated summary\.\)", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text if len(text.split()) >= 20 else None


def page_url(doc: dict) -> str | None:
    src = doc.get("source") or {}
    if src.get("name") != "Project Gutenberg":
        return None
    return src.get("url") or (f"https://www.gutenberg.org/ebooks/{src['id']}" if src.get("id") else None)


def download(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=TIMEOUT_S) as res:
        return res.read().decode("utf-8", errors="replace")


def due(doc: dict, now: datetime | None = None) -> bool:
    """True if this book's outline should be fetched: never fetched, or the page had none a while ago."""
    if not page_url(doc):
        return False
    stored = doc.get("storyOutline")
    if not stored:
        return True
    if stored.get("text"):
        return False
    fetched = stored.get("fetchedAt")
    if not fetched:
        return True
    now = now or datetime.now(timezone.utc)
    return fetched.replace(tzinfo=fetched.tzinfo or timezone.utc) < now - ASK_AGAIN_AFTER


def fetch_and_store(books, doc: dict, get=download) -> str:
    """Fetches the outline for `doc` (a books document) and stores it. Returns the text ("" if the page has none).
    Network trouble raises and nothing is stored, so it is tried again next time."""
    text = outline_from_page(get(page_url(doc))) or ""
    books.update_one({"_id": doc["_id"]}, {"$set": {"storyOutline": {
        "text": text, "source": "gutenberg", "fetchedAt": datetime.now(timezone.utc)}}})
    return text
