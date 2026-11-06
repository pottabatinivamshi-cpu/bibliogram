"""Project Gutenberg .txt input: boilerplate, metadata, unwrapping, contents, headings, spoiler boundary.
All samples are small inline strings; nothing is downloaded."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from types import SimpleNamespace

from booksum.backends import ExtractiveGenerator
from booksum.database import SQLiteRepository
from booksum.gutenberg import load_gutenberg_text, parse_header, strip_boilerplate, unwrap, clean_body
from booksum.parser import parse_raw_text


def _para(sentence: str, n: int = 6, width: int = 70) -> str:
    """n copies of a sentence, hard-wrapped at ~70 characters like a Gutenberg file."""
    words, lines, cur = (sentence + " ") * n, [], ""
    for w in words.split():
        if len(cur) + len(w) + 1 > width:
            lines.append(cur)
            cur = w
        else:
            cur = f"{cur} {w}".strip()
    return "\n".join(lines + [cur])


HEADER = """The Project Gutenberg eBook of The Lantern House

This eBook is for the use of anyone anywhere in the United States and
most other parts of the world at no cost and with almost no restrictions
whatsoever. You may copy it, give it away or re-use it under the terms
of the Project Gutenberg License included with this eBook or online.

Title: The Lantern House

Author: Mara Quill

Release date: March 3, 2004 [eBook #9876]
                Most recently updated: May 1, 2021

Language: English

Credits: Volunteers

*** START OF THE PROJECT GUTENBERG EBOOK THE LANTERN HOUSE ***
"""

FOOTER = """
*** END OF THE PROJECT GUTENBERG EBOOK THE LANTERN HOUSE ***

Updated editions will replace the previous one--the old editions will
be renamed. Section 1. General Terms of Use and Redistributing Project
Gutenberg-tm electronic works. LICENSE TEXT THAT MUST NEVER BE SUMMARISED.
"""

BODY = f"""

Produced by Some Volunteer and the Online Distributed Proofreading Team


THE LANTERN HOUSE

by Mara Quill


CONTENTS

 CHAPTER I.     The Arrival
 CHAPTER II.    The Locked Room
 CHAPTER III.   The Confession


CHAPTER I.

The Arrival

{_para("Ada Finch arrived at the lantern house on a cold night and met the old keeper by the gate.")}

[Illustration: _The keeper at the gate._]

{_para("The keeper told Ada that nobody had climbed the tower since the storm, and she _believed_ him.")}


CHAPTER II.

The Locked Room

{_para("Ada found a locked room under the stairs and heard someone moving behind the oak door.")}

[Footnote 1: The oak door was brought from the old chapel
in the village.]

{_para("Ada borrowed the brass key from the kitchen and opened the locked room at midnight.")}


CHAPTER III.

The Confession

{_para("Zebulon Crane confessed that he had hidden the stolen emeralds inside the lighthouse lamp.")}

{_para("Zebulon Crane was arrested by the constable and the emeralds went back to the museum.")}
"""

SAMPLE = HEADER + BODY + FOOTER


def test_header_and_license_are_stripped_and_metadata_parsed():
    meta = parse_header(SAMPLE)
    assert meta["title"] == "The Lantern House"
    assert meta["author"] == "Mara Quill"
    assert meta["language"] == "en" and meta["language_name"] == "English"
    assert meta["release_date"] == "March 3, 2004"
    assert meta["gutenberg_id"] == "9876"

    body = strip_boilerplate(SAMPLE)
    assert "Project Gutenberg License" not in body and "LICENSE TEXT" not in body and "START OF" not in body
    assert "Ada Finch arrived" in body

    book = load_gutenberg_text(SAMPLE, "pg9876.txt")
    assert book["meta"]["book_id"] == "pg9876-the-lantern-house"
    assert book["meta"]["source"] == "gutenberg" and book["meta"]["source_file"] == "pg9876.txt"
    text = book["text"]
    assert "Produced by" not in text and "Illustration" not in text and "Footnote" not in text
    assert "_" not in text and "she believed him" in text


def test_old_style_markers_are_handled():
    old = ("The Project Gutenberg EBook of Old Tale, by Ann Bee\n\nLegal small print here.\n"
           "*END*THE SMALL PRINT! FOR PUBLIC DOMAIN ETEXTS*Ver.04.29.93*END*\n\n"
           + _para("The miller sold his grain at the fair and walked home in the rain.") + "\n\n"
           "End of the Project Gutenberg EBook of Old Tale, by Ann Bee\n\nMore license.\n")
    meta = parse_header(old)
    assert meta["title"] == "Old Tale" and meta["author"] == "Ann Bee"
    body = strip_boilerplate(old)
    assert body.startswith("The miller") and "license" not in body.lower() and "small print" not in body.lower()


def test_hard_wrapped_lines_are_unwrapped_and_paragraph_breaks_kept():
    wrapped = "It was a dark\nand stormy night;\nthe rain fell.\n\nThe second\nparagraph starts here.\n"
    assert unwrap(wrapped) == "It was a dark and stormy night; the rain fell.\n\nThe second paragraph starts here."
    book = load_gutenberg_text(SAMPLE)
    first = book["chapters"][0]["text"].split("\n\n")
    assert len(first) == 2 and all("\n" not in p for p in first)
    assert first[0].startswith("Ada Finch arrived") and first[1].startswith("The keeper told Ada")


def test_bracket_blocks_are_removed():
    t = "Before.\n\n[Illustration: A picture\nof a [small] dog]\n\nAfter.[1]\n\n[Footnote 1: A note\nover lines.]\n"
    out = clean_body(t)
    assert "picture" not in out and "note" not in out and "[1]" not in out
    assert "Before." in out and "After." in out


def test_contents_list_is_not_treated_as_chapters():
    book = load_gutenberg_text(SAMPLE)
    titles = [c["title"] for c in book["chapters"]]
    assert titles == ["Chapter I: The Arrival", "Chapter II: The Locked Room", "Chapter III: The Confession"]
    assert [c["number"] for c in book["chapters"]] == [1, 2, 3]
    assert book["report"]["chapter_method"] == "toc"
    assert all("CONTENTS" not in c["text"] for c in book["chapters"])


def test_contents_list_without_usable_toc_falls_back_to_headings():
    body = ("CONTENTS\n\n  Strange Title One\n  Strange Title Two\n\n\n"
            "STAVE ONE\n\n" + _para("Scrooge counted his coins in the cold office by one candle.") + "\n\n\n"
            "STAVE TWO\n\n" + _para("A ghost arrived at midnight and led Scrooge back to his school.") + "\n")
    book = load_gutenberg_text(body)
    assert [c["title"] for c in book["chapters"]] == ["Stave One", "Stave Two"]
    assert all("Strange Title" not in c["text"] for c in book["chapters"])


def test_gutenberg_headings_are_detected():
    w = lambda s: "\n\n" + _para(s, 8) + "\n\n"
    text = ("CHAPTER I.\n" + w("Ana walked to the river and found a boat.")
            + "CHAPTER II.\n" + w("Ben followed her because he feared the storm."))
    assert [c["title"] for c in parse_raw_text(text)] == ["Chapter I", "Chapter II"]

    text = ("STAVE ONE\n" + w("Marley was dead to begin with, and Scrooge knew it.")
            + "STAVE TWO\n" + w("The first spirit came when the bell struck one."))
    assert [c["title"] for c in parse_raw_text(text)] == ["Stave One", "Stave Two"]

    text = ("I.\n" + w("Gregor woke and found himself changed into a beetle.")
            + "II.\n" + w("His sister brought him milk and bread in a bowl.")
            + "XII.\n" + w("The family took the tram into the open country."))
    chs = parse_raw_text(text)
    assert [c["title"] for c in chs] == ["Chapter I", "Chapter II", "Chapter XII"]
    assert [c["printed_number"] for c in chs] == [1, 2, 12]

    text = ("LETTER 1\n" + w("I arrived in the north and hired a ship.")
            + "Chapter 1\n" + w("I was born in Geneva to a respected family."))
    assert [c["title"] for c in parse_raw_text(text)] == ["Letter 1", "Chapter 1"]

    text = ("VOLUME I\n\nCHAPTER 1\n" + w("The family moved to the country house.")
            + "CHAPTER 2\n" + w("The neighbours came to dinner in the evening.")
            + "VOLUME II\n\nCHAPTER 1\n" + w("Winter came and the roads were closed by snow."))
    chs = parse_raw_text(text)
    assert [c["title"] for c in chs] == ["Volume I · Chapter 1", "Volume I · Chapter 2", "Volume II · Chapter 1"]
    assert [c["part"] for c in chs] == ["Volume I", "Volume I", "Volume II"]


def test_nested_parts_become_book_parts():
    w = lambda s: "\n\n" + _para(s, 8) + "\n\n"
    body = ("CONTENTS\n\n PART I\n  CHAPTER 1\n  CHAPTER 2\n PART II\n  CHAPTER 3\n\n\n"
            "PART I\n\nCHAPTER 1\n" + w("The family moved to the country house.")
            + "CHAPTER 2\n" + w("The neighbours came to dinner in the evening.")
            + "PART II\n\nCHAPTER 3\n" + w("Winter came and the roads were closed by snow."))
    book = load_gutenberg_text(body)
    assert [c["number"] for c in book["chapters"]] == [1, 2, 3]
    assert book["meta"]["parts"] == [[1, 2], [3, 3]]
    assert book["chapters"][2]["title"] == "Part II · Chapter 3"


def test_book_without_headings_uses_3000_word_sections():
    body = "\n\n".join(_para("The river ran past the mill and the miller watched it all day.", 4) for _ in range(250))
    book = load_gutenberg_text(body)
    assert book["report"]["chapter_method"] == "sections" and len(book["chapters"]) >= 3


def _run_args(**kw):
    base = dict(title=None, author="", genre="", intent="default", up_to=None, page_words=None, thorough=False,
                debug=False)
    base.update(kw)
    return SimpleNamespace(**base)


def test_up_to_2_never_includes_chapter_3():
    from run_txt import summarize_book
    book = load_gutenberg_text(SAMPLE, "pg9876.txt")
    for summary_type in ("gist", "chapter", "page", "blurb"):
        res = summarize_book(None, summary_type, _run_args(up_to=2), ExtractiveGenerator(), SQLiteRepository(), book)
        md = res["markdown"]
        assert "Zebulon" not in md and "emerald" not in md.lower() and "confess" not in md.lower(), summary_type
        assert "Chapter III" not in md
        chapters = {s.get("chapter") for s in res["out"]["sections"] if s.get("chapter")}
        assert chapters <= {1, 2}
    full = summarize_book(None, "chapter", _run_args(), ExtractiveGenerator(), SQLiteRepository(), book)
    assert "Zebulon" in full["markdown"]            # the boundary, not the cleaner, kept it out above


def test_page_type_is_labelled_by_part_and_internal_pages():
    from run_txt import summarize_book
    book = load_gutenberg_text(SAMPLE, "pg9876.txt")
    res = summarize_book(None, "page", _run_args(page_words=60), ExtractiveGenerator(), SQLiteRepository(), book)
    heads = [s["heading"] for s in res["out"]["sections"]]
    assert heads[0].startswith("Part 1, page") and "Chapter I: The Arrival" in heads[0]
    assert all(" PDF" not in h for h in heads)


# ---------------------------------------------------------------------------------------------------------------
# genre detection on classic books
# ---------------------------------------------------------------------------------------------------------------
from booksum.genre_classifier import GenreClassifier, is_story

STORY = ("“You can stay if you like,” said the Hatter. “You will learn a lesson,” replied Alice, and she walked down "
         "the long garden to the old table where the others sat waiting for their tea in the afternoon sun. ")


def test_dialogue_with_you_can_is_not_self_help():
    res = GenreClassifier().classify(STORY * 60)
    assert is_story(STORY * 60)
    assert res.genre == "fiction" and res.method == "style"


def test_story_with_strong_genre_keeps_it():
    text = ("“He was murdered,” said the detective. “The police have a suspect, and the witness saw the corpse,” "
            "replied the inspector, who had found a clue and the poison in the study that night. ") * 40
    assert GenreClassifier().classify(text).genre == "mystery_thriller"


def test_love_words_without_dialogue_are_not_romance():
    text = ("The wise man loves truth, and the heart of a good life is virtue. Philosophers from Plato to Kant ask what "
            "virtue is, and the stoic answers that ethics and logic govern the soul of man at every hour. ") * 40
    assert GenreClassifier().classify(text).genre == "philosophy"


def test_mixed_story_stays_plain_fiction_with_guess_as_secondary():
    text = ("“My beloved darling,” said the lover, “I long to marry you,” with passion and devotion, and the "
            "courtship went on. "
            "“The ghost is hideous,” replied the fiend, “and the haunted monster is a ghastly demon,” he cried. ") * 40
    res = GenreClassifier().classify(text)
    assert res.genre == "fiction" and res.secondary in ("romance_love", "horror")
