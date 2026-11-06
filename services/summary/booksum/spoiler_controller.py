"""Retrieval-level spoiler control.  The boundary is compiled into SQL predicates (database._allowed_sql); the summariser
only ever receives a `BoundedBookView` that cannot address data beyond the boundary: future text is never loaded, embedded,
scored, retrieved or verified against.  Contrast with prompt-level "please avoid spoilers", where future text is in context."""
from __future__ import annotations
from dataclasses import dataclass
import numpy as np
from .database import BookRepository


class SpoilerViolation(Exception):
    pass


@dataclass(frozen=True)
class Boundary:
    max_chapter: int
    max_page: int | None = None     # partial progress inside max_chapter (global page number)

    def allows(self, chapter: int, page: int | None = None) -> bool:
        if chapter < self.max_chapter:
            return True
        if chapter == self.max_chapter:
            return self.max_page is None or page is None or page <= self.max_page
        return False


class BoundedBookView:
    def __init__(self, repo: BookRepository, book_id: str, boundary: Boundary):
        self._repo, self.book_id, self.boundary = repo, book_id, boundary

    def meta(self) -> dict:
        m = self._repo.get_book(self.book_id)
        m["total_chapters_visible"] = min(m["total_chapters"], self.boundary.max_chapter)
        m.pop("total_pages", None)  # page count of the whole book would itself reveal the length
        return m

    def chapters(self) -> list[int]:
        return list(range(1, self.meta()["total_chapters_visible"] + 1))

    def get_chapter(self, n: int) -> dict:
        if not self.boundary.allows(n):
            raise SpoilerViolation(f"chapter {n} is beyond boundary {self.boundary}")
        return self._repo.get_chapter(self.book_id, n)

    def get_pages(self, a: int, b: int) -> list[dict]:
        rows = self._repo.get_pages(self.book_id, a, b)
        if any(not self.boundary.allows(r["chapter_number"], r["page_number"]) for r in rows):
            raise SpoilerViolation(f"pages {a}-{b} cross boundary {self.boundary}")
        return rows

    def sentences(self, chapter=None, pages=None) -> list[dict]:
        if chapter is not None and not self.boundary.allows(chapter):
            raise SpoilerViolation(f"chapter {chapter} beyond {self.boundary}")
        return self._repo.fetch_sentences(self.book_id, self.boundary.max_chapter, self.boundary.max_page, chapter, pages)

    def chunks(self, chapter=None) -> list[dict]:
        return self._repo.fetch_chunks(self.book_id, self.boundary.max_chapter, self.boundary.max_page, chapter)

    def chunk_matrix(self, chapter=None):
        ch = self.chunks(chapter)
        M = np.stack([c["embedding"] for c in ch]) if ch else np.zeros((0, 1), np.float32)
        return ch, M


class SpoilerController:
    MODES = ("spoiler_free", "current_chapter", "up_to", "full")

    def __init__(self, repo: BookRepository):
        self.repo = repo

    def make_boundary(self, book_id, mode: str, current_chapter: int | None = None, up_to: int | None = None,
                      current_page: int | None = None) -> Boundary:
        total = self.repo.get_book(book_id)["total_chapters"]
        if mode == "full":
            return Boundary(total)
        if current_chapter is None:
            raise ValueError("current_chapter (reader position) is required for this mode")
        cur = min(current_chapter, total)
        if mode in ("spoiler_free", "current_chapter"):
            return Boundary(cur, current_page)
        if mode == "up_to":
            return Boundary(min(up_to or cur, cur))          # a user can never request beyond their own position
        raise ValueError(mode)

    def view(self, book_id, boundary: Boundary) -> BoundedBookView:
        return BoundedBookView(self.repo, book_id, boundary)
