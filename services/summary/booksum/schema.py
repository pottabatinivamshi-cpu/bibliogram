from __future__ import annotations
from dataclasses import dataclass, field


@dataclass
class Unit:
    sent_id: int
    chapter: int
    page: int
    idx: int
    text: str
    score: float
    entities: list
    funcs: dict


@dataclass
class Claim:
    text: str
    sent_id: int | None
    chapter: int
    page: int
    idx: int
    score: float
    funcs: dict
    tier: int = 1
    refs: list = field(default_factory=list)   # evidence: [{chapter, pages, chunk_id, sentence, how}]
    verified: bool | None = None
    support: float | None = None
    note: str = ""


@dataclass
class ChapterNode:
    chapter: int
    density: float
    tier: int
    budget: int
    pool_size: int
    claims: list
    n_sentences: int


@dataclass
class SummaryRequest:
    book_id: str
    level: str = "book"                 # page | section | chapter | part | book | delta
    target: object = None               # page no. | (chapter, section) | chapter no. | part idx (1-based)
    intent: str = "default"
    boundary_mode: str = "spoiler_free"  # spoiler_free | current_chapter | up_to | full
    current_chapter: int | None = None
    current_page: int | None = None
    up_to: int | None = None
    user_id: str = "anon"
    genre_override: str | None = None
    update_reader_state: bool = False


@dataclass
class SummaryResult:
    request: SummaryRequest
    boundary: object
    genre: str
    claims: list
    text: str
    sections: dict
    open_threads: list
    character_cards: list
    issues: list
    delta: dict | None
    cost: dict
    latency_s: float
    peak_mb: float
    stats: dict
    paragraphs: list = field(default_factory=list)   # written prose, one string per paragraph
    family: str = "general"                          # fiction | nonfiction | history | science | general
