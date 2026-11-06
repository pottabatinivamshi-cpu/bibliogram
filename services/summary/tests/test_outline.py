"""Story outlines from Gutenberg pages, without any network: the page download is a plain function."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from datetime import datetime, timedelta, timezone

from app import gutenberg_outline as G

GUTENBERG = {"name": "Project Gutenberg", "id": "345", "url": "https://www.gutenberg.org/ebooks/345"}
PAGE = ('<div class="summary-text-container"><span class="readmore-container"><!-- Always visible -->'
        '"Dracula" by Bram Stoker is a Gothic novel. The story follows solicitor Jonathan Harker&#39;s encounter '
        'with Count Dracula in Transylvania, and a small group must hunt the vampire down across '
        '<span class="toggle-content">England. (This is an automatically generated summary.)</span>'
        '<label for="toggle"><span class="readmore">Read more</span></label></span></div>')


class Books:
    def __init__(self):
        self.saved = {}

    def update_one(self, q, update):
        self.saved[q["_id"]] = update["$set"]["storyOutline"]


def test_outline_is_read_from_the_page_without_the_widget_or_note():
    text = G.outline_from_page(PAGE)
    assert text.startswith('"Dracula" by Bram Stoker') and "Jonathan Harker's" in text and text.endswith("England.")
    assert "Read more" not in text and "automatically generated" not in text


def test_page_without_an_outline_gives_none():
    assert G.outline_from_page("<html><body>No summary here</body></html>") is None


def test_new_books_are_due_and_books_with_an_outline_are_not():
    now = datetime(2026, 11, 5, tzinfo=timezone.utc)
    assert G.due({"source": GUTENBERG}, now)
    assert not G.due({"source": GUTENBERG, "storyOutline": {"text": "An outline."}}, now)
    assert not G.due({"source": {"name": "Somewhere else"}}, now)
    empty = {"text": "", "fetchedAt": now - timedelta(days=2)}
    assert not G.due({"source": GUTENBERG, "storyOutline": empty}, now)
    empty["fetchedAt"] = now - timedelta(days=40)
    assert G.due({"source": GUTENBERG, "storyOutline": empty}, now)


def test_fetch_stores_the_outline_and_remembers_pages_without_one():
    books = Books()
    assert "Harker" in G.fetch_and_store(books, {"_id": "b1", "source": GUTENBERG}, get=lambda url: PAGE)
    assert "Harker" in books.saved["b1"]["text"]
    assert G.fetch_and_store(books, {"_id": "b2", "source": GUTENBERG}, get=lambda url: "<html></html>") == ""
    assert books.saved["b2"]["text"] == "" and books.saved["b2"]["fetchedAt"]


def test_network_trouble_stores_nothing():
    def offline(url):
        raise OSError("offline")
    books = Books()
    try:
        G.fetch_and_store(books, {"_id": "b3", "source": GUTENBERG}, get=offline)
    except OSError:
        pass
    assert "b3" not in books.saved
