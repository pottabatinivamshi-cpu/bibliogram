from __future__ import annotations
import json
from dataclasses import dataclass, field, asdict


@dataclass
class ReaderState:
    user_id: str
    book_id: str
    completed_chapters: list = field(default_factory=list)
    last_summary_position: int = 0
    known_characters: list = field(default_factory=list)
    known_relationships: list = field(default_factory=list)   # ["A|B:type"]
    known_events: list = field(default_factory=list)          # sentence ids already surfaced
    unresolved_conflicts: list = field(default_factory=list)  # sent ids of open threads at last summary
    allowed_information_boundary: int = 0

    def to_json(self):
        return json.dumps(asdict(self))

    @classmethod
    def from_json(cls, s):
        return cls(**json.loads(s))
