"""Book database abstraction.  `BookRepository` is the only contract downstream code relies on; implement it for
MongoDB / PostgreSQL / Firebase / S3 and nothing else changes.  `SQLiteRepository` is the local demo implementation."""
from __future__ import annotations
import json, sqlite3
from abc import ABC, abstractmethod
import numpy as np

SCHEMA = """
CREATE TABLE IF NOT EXISTS books(book_id TEXT PRIMARY KEY, title TEXT, author TEXT, genre TEXT, language TEXT,
    total_pages INT, total_chapters INT, parts TEXT);
CREATE TABLE IF NOT EXISTS chapters(chapter_id INTEGER PRIMARY KEY AUTOINCREMENT, book_id TEXT, chapter_number INT,
    title TEXT, text TEXT, start_page INT, end_page INT);
CREATE TABLE IF NOT EXISTS chunks(chunk_id INTEGER PRIMARY KEY AUTOINCREMENT, book_id TEXT, chapter_id INT,
    chapter_number INT, page_number INT, section_idx INT, text TEXT, func_mass TEXT, embedding BLOB);
CREATE TABLE IF NOT EXISTS sentences(sent_id INTEGER PRIMARY KEY AUTOINCREMENT, book_id TEXT, chapter_number INT,
    page_number INT, chunk_id INT, idx INT, text TEXT, entities TEXT, funcs TEXT, event_score REAL);
CREATE TABLE IF NOT EXISTS book_memory(book_id TEXT PRIMARY KEY, memory_json TEXT);
CREATE TABLE IF NOT EXISTS reader_state(user_id TEXT, book_id TEXT, state_json TEXT, PRIMARY KEY(user_id, book_id));
CREATE INDEX IF NOT EXISTS ix_chunks ON chunks(book_id, chapter_number, page_number);
CREATE INDEX IF NOT EXISTS ix_sent ON sentences(book_id, chapter_number, page_number);
"""


class BookRepository(ABC):
    @abstractmethod
    def get_book(self, book_id: str) -> dict: ...
    @abstractmethod
    def get_chapter(self, book_id: str, chapter_number: int) -> dict: ...
    @abstractmethod
    def get_pages(self, book_id: str, start_page: int, end_page: int) -> list[dict]: ...
    @abstractmethod
    def fetch_chunks(self, book_id: str, max_chapter: int | None, max_page: int | None = None,
                     chapter: int | None = None) -> list[dict]: ...
    @abstractmethod
    def fetch_sentences(self, book_id: str, max_chapter: int | None, max_page: int | None = None,
                        chapter: int | None = None, pages: tuple | None = None) -> list[dict]: ...


def _allowed_sql(max_chapter, max_page, chapter, pages=None):
    """The spoiler boundary as a SQL predicate: rows beyond the boundary are never *read*, not merely filtered later."""
    w, p = [], []
    if max_chapter is not None:
        if max_page is not None:
            w.append("(chapter_number < ? OR (chapter_number = ? AND page_number <= ?))")
            p += [max_chapter, max_chapter, max_page]
        else:
            w.append("chapter_number <= ?")
            p.append(max_chapter)
    if chapter is not None:
        w.append("chapter_number = ?")
        p.append(chapter)
    if pages is not None:
        w.append("page_number BETWEEN ? AND ?")
        p += list(pages)
    return (" AND " + " AND ".join(w)) if w else "", p


class SQLiteRepository(BookRepository):
    def __init__(self, path: str = ":memory:"):
        self.db = sqlite3.connect(path)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)

    # ---- write side (ingestion only; never handed to the summariser) ----
    def add_book(self, meta: dict, segmented: list[dict]):
        self.db.execute("DELETE FROM books WHERE book_id=?", (meta["book_id"],))
        for t in ("chapters", "chunks", "sentences", "book_memory"):
            self.db.execute(f"DELETE FROM {t} WHERE book_id=?", (meta["book_id"],))
        total_pages = sum(len(c["pages"]) for c in segmented)
        self.db.execute("INSERT INTO books VALUES (?,?,?,?,?,?,?,?)",
                        (meta["book_id"], meta["title"], meta.get("author", ""), meta.get("genre", ""),
                         meta.get("language", "en"), total_pages, len(segmented), json.dumps(meta.get("parts"))))
        for c in segmented:
            cur = self.db.execute("INSERT INTO chapters(book_id,chapter_number,title,text,start_page,end_page) VALUES (?,?,?,?,?,?)",
                                  (meta["book_id"], c["number"], c["title"], c["text"], c["start_page"], c["end_page"]))
            c["chapter_id"] = cur.lastrowid
        self.db.commit()

    def add_chunk(self, book_id, chapter_id, chapter_number, page, section, text, func_mass, emb: np.ndarray) -> int:
        cur = self.db.execute("INSERT INTO chunks(book_id,chapter_id,chapter_number,page_number,section_idx,text,func_mass,embedding) "
                              "VALUES (?,?,?,?,?,?,?,?)", (book_id, chapter_id, chapter_number, page, section, text,
                                                           json.dumps(func_mass), emb.astype(np.float32).tobytes()))
        return cur.lastrowid

    def add_sentence(self, book_id, chapter_number, page, chunk_id, idx, text, entities, funcs, ev) -> int:
        cur = self.db.execute("INSERT INTO sentences(book_id,chapter_number,page_number,chunk_id,idx,text,entities,funcs,event_score) "
                              "VALUES (?,?,?,?,?,?,?,?,?)", (book_id, chapter_number, page, chunk_id, idx, text,
                                                             json.dumps(entities), json.dumps(funcs), ev))
        return cur.lastrowid

    def set_genre(self, book_id, genre):
        self.db.execute("UPDATE books SET genre=? WHERE book_id=?", (genre, book_id))
        self.db.commit()

    def save_memory(self, book_id, memory_json: str):
        self.db.execute("INSERT OR REPLACE INTO book_memory VALUES (?,?)", (book_id, memory_json))
        self.db.commit()

    def load_memory(self, book_id) -> str | None:
        r = self.db.execute("SELECT memory_json FROM book_memory WHERE book_id=?", (book_id,)).fetchone()
        return r[0] if r else None

    def save_reader_state(self, user_id, book_id, state_json):
        self.db.execute("INSERT OR REPLACE INTO reader_state VALUES (?,?,?)", (user_id, book_id, state_json))
        self.db.commit()

    def load_reader_state(self, user_id, book_id) -> str | None:
        r = self.db.execute("SELECT state_json FROM reader_state WHERE user_id=? AND book_id=?", (user_id, book_id)).fetchone()
        return r[0] if r else None

    # ---- read side ----
    def get_book(self, book_id):
        r = self.db.execute("SELECT * FROM books WHERE book_id=?", (book_id,)).fetchone()
        if not r:
            raise KeyError(book_id)
        d = dict(r)
        d["parts"] = json.loads(d["parts"]) if d.get("parts") else None
        return d

    def get_chapter(self, book_id, chapter_number):
        r = self.db.execute("SELECT * FROM chapters WHERE book_id=? AND chapter_number=?", (book_id, chapter_number)).fetchone()
        if not r:
            raise KeyError((book_id, chapter_number))
        return dict(r)

    def get_pages(self, book_id, start_page, end_page):
        rows = self.db.execute("SELECT chunk_id,chapter_number,page_number,text FROM chunks WHERE book_id=? AND page_number BETWEEN ? AND ? "
                               "ORDER BY page_number", (book_id, start_page, end_page)).fetchall()
        return [dict(r) for r in rows]

    def fetch_chunks(self, book_id, max_chapter, max_page=None, chapter=None):
        w, p = _allowed_sql(max_chapter, max_page, chapter)
        rows = self.db.execute(f"SELECT chunk_id,chapter_number,page_number,section_idx,text,func_mass,embedding FROM chunks "
                               f"WHERE book_id=?{w} ORDER BY page_number", [book_id] + p).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["func_mass"] = json.loads(d["func_mass"])
            d["embedding"] = np.frombuffer(d["embedding"], dtype=np.float32)
            out.append(d)
        return out

    def fetch_sentences(self, book_id, max_chapter, max_page=None, chapter=None, pages=None):
        w, p = _allowed_sql(max_chapter, max_page, chapter, pages)
        rows = self.db.execute(f"SELECT * FROM sentences WHERE book_id=?{w} ORDER BY chapter_number, idx", [book_id] + p).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["entities"] = json.loads(d["entities"])
            d["funcs"] = json.loads(d["funcs"])
            out.append(d)
        return out
