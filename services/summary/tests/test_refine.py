"""refine_summaries.py without any network: the model is a plain function."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from datetime import datetime, timezone

import pytest  # type: ignore[import-not-found]

import refine_summaries as R

MD = ("# Alice\n*Fiction · gist of the book*\n\n## Overview\n\nAlice falls down a hole and meets a white rabbit.\n\n"
      "## Plot\n\nThe rabbit runs away and Alice follows it to a garden.\n")


def echo(system, user):
    return user.replace("falls down", "tumbles down")


def test_refine_keeps_title_headings_and_sends_only_the_body():
    seen = []
    out = R.refine_text(MD, "gist", lambda s, u: seen.append((s, u)) or echo(s, u))
    assert out.startswith("# Alice\n*Fiction") and "tumbles down" in out and "## Plot" in out
    assert "# Alice" not in seen[0][1] and "whole-book gist" in seen[0][0]


def test_rewrite_with_a_new_name_is_rejected():
    bad = lambda s, u: u.replace("a white rabbit", "the rabbit and then Tweedledum")
    with pytest.raises(ValueError, match="Tweedledum"):
        R.refine_text(MD, "gist", bad)


def test_rewrite_with_changed_headings_is_rejected():
    with pytest.raises(ValueError, match="headings"):
        R.refine_text(MD, "gist", lambda s, u: u.replace("## Plot", "## Story"))


def test_rewrite_that_loses_most_of_the_text_is_rejected():
    with pytest.raises(ValueError, match="shorter"):
        R.refine_text(MD, "gist", lambda s, u: "## Overview")


BLURB = "# Alice\n*Fantasy · blurb*\n\n## Blurb\n\nAlice falls down a hole after a white rabbit. " * 1


def blurb_of(words: int):
    return lambda s, u: "## Blurb\n\n" + " ".join(["Alice"] * words)


def test_blurb_is_written_with_the_blurb_rules_and_accepted_at_100_to_150_words():
    seen = []
    out = R.refine_text(BLURB, "blurb", lambda s, u: seen.append(s) or blurb_of(120)(s, u))
    assert seen[0] == R.blurb_system() == R.BLURB_PROMPT_FILE.read_text(encoding="utf-8").strip()
    assert "Length: 100–150 words." in seen[0] and seen[0].endswith("Return only the final book blurb.")
    assert out.startswith("# Alice") and "## Blurb" in out


@pytest.mark.parametrize("words", [40, 220])
def test_blurb_far_from_100_to_150_words_is_rejected(words):
    with pytest.raises(ValueError, match="blurb is"):
        R.refine_text(BLURB, "blurb", blurb_of(words))


def test_long_summaries_are_split_between_sections():
    body = "".join(f"## Chapter {i}\n\n{'word ' * 400}\n\n" for i in range(10))
    chunks = R.split_chunks(body, limit=5000)
    assert len(chunks) > 1 and "".join(chunks) == body
    assert all(c.startswith("## ") for c in chunks)


def test_pending_query_skips_refined_unless_forced():
    assert "refined_summary" in R.pending_query("summary", False)
    assert "refined_summary" not in R.pending_query("summary", True)


def test_daily_count_starts_at_midnight_utc():
    class Col:
        def count_documents(self, q):
            self.q = q
            return 7
    col = Col()
    assert R.refined_today(col, datetime(2026, 1, 2, 15, 30, tzinfo=timezone.utc)) == 7
    assert col.q["refined_at"]["$gte"] == datetime(2026, 1, 2, tzinfo=timezone.utc)


def test_missing_key_is_a_plain_error(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "groq")
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    with pytest.raises(RuntimeError, match="GROQ_API_KEY"):
        R.make_client()
    monkeypatch.setenv("LLM_PROVIDER", "xai")
    monkeypatch.setenv("XAI_API_KEY", "x")
    monkeypatch.delenv("LLM_MODEL", raising=False)
    with pytest.raises(RuntimeError, match="LLM_MODEL"):
        R.make_client()


GIST_NOTES = ("## Overview\n\nAlice follows a White Rabbit down a hole into Wonderland, where she shrinks and grows, "
              "meets the Cheshire Cat and the Queen of Hearts, and tries to find her way home.\n")


def test_blurb_from_notes_sends_the_prompt_word_for_word_with_the_gist():
    seen = []
    text = R.blurb_from_notes(GIST_NOTES, lambda s, u: seen.append((s, u)) or "## Blurb\n\n" + "Alice wonders. " * 60)
    assert seen[0][0] == R.blurb_system() and seen[0][1] == GIST_NOTES.strip()
    assert not text.startswith("#") and len(text.split()) == 120


def test_blurb_from_notes_rejects_names_missing_from_the_gist():
    with pytest.raises(ValueError, match="Tweedledum"):
        R.blurb_from_notes(GIST_NOTES, lambda s, u: "Alice meets Tweedledum. " + "Alice wonders. " * 55)


def test_blurb_from_notes_rejects_the_wrong_length():
    with pytest.raises(ValueError, match="blurb is"):
        R.blurb_from_notes(GIST_NOTES, lambda s, u: "Alice wonders. " * 10)


def test_blurbs_written_from_the_gist_are_not_polished_again(monkeypatch):
    from app import refine
    monkeypatch.setenv("LLM_PROVIDER", "groq")
    monkeypatch.setenv("GROQ_API_KEY", "x")
    assert refine.wanted({"summary": "## Blurb\n\ntext"})
    assert not refine.wanted({"summary": "## Blurb\n\ntext", "blurb_source": "detailed gist"})


def test_blurb_retries_once_without_the_unknown_names():
    replies = iter(["Alice meets Tweedledum. " + "Alice wonders. " * 55, "Alice wonders. " * 60])
    seen = []
    text = R.blurb_from_notes(GIST_NOTES, lambda s, u: seen.append(u) or next(replies))
    assert "Tweedledum" not in text and "Leave out: Tweedledum" in seen[1] and seen[1].startswith(GIST_NOTES.strip())


def test_word_forms_of_known_names_are_not_new_names():
    assert R.new_names("Harker travels to Transylvania.", "He reaches a Transylvanian castle.") == []


def test_outline_and_notes_are_labelled_for_the_blurb_writer():
    notes = R.blurb_notes("Jonathan Harker visits Count Dracula.", "## Blurb\n\nHe climbs the wall.")
    assert notes.startswith("What the whole book is about") and "Jonathan Harker" in notes
    assert "## Blurb" not in notes and notes.endswith("He climbs the wall.")
    assert R.blurb_notes("", "## Blurb\n\nHe climbs the wall.") == "He climbs the wall."


def test_outline_keeps_the_story_and_drops_remarks_about_the_book():
    from app.books_source import story_only
    out = story_only('"Dracula" by Bram Stoker is a Gothic horror novel published in 1897. The story follows '
                     "Jonathan Harker in Transylvania. This seminal work shaped vampire literature.")
    assert out == "The story follows Jonathan Harker in Transylvania."


def test_outline_stops_before_it_tells_the_ending():
    from app.books_source import story_only
    out = story_only("They reach the shore and build a settlement, undergoing adventures before being rescued; "
                     "some refuse rescue and remain on the island.")
    assert out == "They reach the shore and build a settlement, undergoing adventures."


def test_titles_are_not_new_names():
    assert R.new_names("Lestrade arrives.", "Then Inspector Lestrade arrives.") == []
