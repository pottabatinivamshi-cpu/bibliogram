import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
import pytest  # type: ignore[import-not-found]
from booksum.database import SQLiteRepository
from booksum.pipeline import BookSummarizationPipeline
from booksum.sample_data import SAMPLE_META, SAMPLE_TEXT
from booksum.schema import SummaryRequest
from booksum.spoiler_controller import Boundary, SpoilerViolation, SpoilerController
from booksum.evidence_verifier import EvidenceVerifier
from booksum.retriever import Retriever
from booksum.config import PipelineConfig
from booksum.backends import HashingEmbedder
from booksum.evaluation import lexical_future_leak

BID = SAMPLE_META["book_id"]


@pytest.fixture(scope="module")
def P():
    # the spoiler tests need several pages per chapter, so keep the old small page size for the tiny sample book
    p = BookSummarizationPipeline(SQLiteRepository(), PipelineConfig(page_words=55))
    p.ingest(SAMPLE_META, SAMPLE_TEXT)
    return p


def test_view_blocks_future_chapter(P):
    v = P.ctrl.view(BID, Boundary(5))
    with pytest.raises(SpoilerViolation):
        v.get_chapter(6)
    assert all(r["chapter_number"] <= 5 for r in v.sentences())
    assert max(c["chapter_number"] for c in v.chunks()) == 5


def test_partial_page_boundary(P):
    ch5 = P.repo.get_chapter(BID, 5)
    b = Boundary(5, ch5["start_page"])
    v = P.ctrl.view(BID, b)
    assert max(c["page_number"] for c in v.chunks()) == ch5["start_page"]


def test_retriever_never_returns_future_even_for_future_only_query(P):
    r = Retriever(HashingEmbedder())
    v = P.ctrl.view(BID, Boundary(5))
    hits = r.search(v, "Pell confessed forging prescriptions arrested", k=10)
    assert hits and all(h["chapter_number"] <= 5 for h in hits)


def test_no_future_terms_in_any_level(P):
    for k in range(1, 8):
        for level, tgt in (("book", None), ("chapter", k), ("part", 1)):
            try:
                res = P.summarize(SummaryRequest(BID, level, tgt, current_chapter=k))
            except SpoilerViolation:
                continue
            assert all(c.chapter <= k for c in res.claims)
            assert lexical_future_leak(res.text, P.repo, BID, Boundary(k)) == 0


def test_user_cannot_request_beyond_position(P):
    with pytest.raises(SpoilerViolation):
        P.summarize(SummaryRequest(BID, "chapter", 7, current_chapter=5))
    b = SpoilerController(P.repo).make_boundary(BID, "up_to", current_chapter=5, up_to=8)
    assert b.max_chapter == 5


def test_pruned_memory_has_no_future_facts(P):
    mv = P._memview(BID, 5)
    assert "Julian Pell" in mv.characters() and mv.status("Julian Pell") is None
    assert all(e["chapter"] <= 5 for e in mv.mem.events)
    assert all(c["resolved"] is None or c["resolved"] <= 5 for c in mv.mem.conflicts)


def test_verifier_rejects_fabrication_and_future_claims(P):
    ver = EvidenceVerifier(Retriever(HashingEmbedder()), HashingEmbedder(), PipelineConfig())
    v5 = P.ctrl.view(BID, Boundary(5))
    assert ver.verify_text("Voss found his coat in the garden and a ledger in his drawer.", v5)[0]
    assert not ver.verify_text("The Mayor of Paris was arrested by Voss in Vienna.", v5)[0]
    assert not ver.verify_text("Pell confessed that he was forging prescriptions.", v5)[0]          # future fact
    assert ver.verify_text("Pell confessed that he was forging prescriptions.", P.ctrl.view(BID, Boundary(8)))[0]


def test_delta_only_covers_window(P):
    P.summarize(SummaryRequest(BID, "book", current_chapter=3, user_id="t", update_reader_state=True))
    d = P.summarize(SummaryRequest(BID, "delta", current_chapter=5, user_id="t"))
    assert d.delta["lo"] == 3 and d.delta["hi"] == 5
    main = [c for c in d.claims if c.note != "memory"]
    assert main and all(3 < c.chapter <= 5 for c in main)


def test_adaptive_reduces_tokens(P):
    from dataclasses import replace
    cfg = PipelineConfig(page_words=55, sentence_rewrite=True)   # token cost is only incurred by per-sentence rewriting
    a = BookSummarizationPipeline(P.repo, cfg).summarize(SummaryRequest(BID, "book", current_chapter=8))
    b = BookSummarizationPipeline(P.repo, replace(cfg, use_adaptive=False)).summarize(SummaryRequest(BID, "book", current_chapter=8))
    assert a.cost["llm_tokens"] < b.cost["llm_tokens"]


# ---------------------------------------------------------------------------------------------------------------
# paragraph writer + genre families
# ---------------------------------------------------------------------------------------------------------------
from booksum.backends import Generator
from booksum.genre_classifier import GenreClassifier
from booksum.writer import Evidence, SummaryWriter


class FakeLLM(Generator):
    can_write = True

    def __init__(self, reply):
        self.reply = reply
        self.prompts = []

    def chat(self, system, user, max_new_tokens=512, temperature=0.0):
        self.prompts.append((system, user))
        return self.reply


EV = [Evidence("Voss searched the study and discovered a torn letter hidden in the fireplace ashes.", 2, 5),
      Evidence("Oliver Hale argued bitterly with Voss about his uncle's will.", 2, 5),
      Evidence("Clara Hale said her husband had been receiving threatening letters for weeks.", 2, 6)]


def test_writer_drops_invented_facts():
    reply = ("Here is a summary:\n\nVoss searches the study and discovers a torn letter hidden in the fireplace ashes. "
             "Oliver Hale argues bitterly with Voss about his uncle's will. "
             "Clara Hale says her husband had been receiving threatening letters for weeks. "
             "Inspector Graves arrives from London in 1902.")
    w = SummaryWriter(FakeLLM(reply), HashingEmbedder(), PipelineConfig())
    res = w.write(EV, "Summarize.", target_words=40)
    assert res.mode == "llm"
    assert "Graves" not in res.text and "1902" not in res.text and "Here is" not in res.text
    assert any("Graves" in d["text"] for d in res.dropped)


def test_writer_outputs_paragraphs_not_bullets():
    reply = ("- Voss searches the study and finds a torn letter in the fireplace ashes.\n"
             "- Oliver Hale argues with Voss about his uncle's will.\n\n"
             "* Clara Hale says her husband had received threatening letters for weeks.")
    w = SummaryWriter(FakeLLM(reply), HashingEmbedder(), PipelineConfig())
    res = w.write(EV, "Summarize.", target_words=40, n_paragraphs=1)
    assert res.paragraphs and all(not p.lstrip().startswith(("-", "*", "•")) for p in res.paragraphs)


def test_writer_falls_back_without_model():
    w = SummaryWriter(None, HashingEmbedder(), PipelineConfig())
    res = w.write(EV, "Summarize.", target_words=40)
    assert res.mode == "extractive" and "torn letter" in res.text


def test_writer_falls_back_when_model_hallucinates():
    w = SummaryWriter(FakeLLM("Napoleon Bonaparte invades Russia in 1812. The Tsar burns Moscow."),
                      HashingEmbedder(), PipelineConfig())
    res = w.write(EV, "Summarize.", target_words=40)
    assert res.mode == "extractive" and "Napoleon" not in res.text


GENRE_SAMPLES = {
    "mystery_thriller": "Detective Rao studied the corpse in the locked study. The murder weapon was missing, and the "
                        "butler's alibi was weak. Forensic tests found poison. Every suspect had a motive.",
    "psychological_thriller": "Theo was a psychotherapist at a psychiatric unit. His patient had not spoken since the "
                              "trauma. In every therapy session he sensed her obsession and paranoia.",
    "romance_love": "She had loved him since the wedding. Every kiss carried longing and passion; the heartbreak taught "
                    "her devotion. Her beloved returned and the old affection bloomed.",
    "fiction_adventure": "The wizard spoke of an ancient prophecy. A dragon guarded the treasure in the dungeon, and the "
                         "hero began the quest to open the portal to the hidden realm.",
    "horror": "The house was haunted. A ghost walked the halls and a demon lived in the crypt beneath the graveyard. "
              "The possessed girl screamed during the exorcism ritual.",
    "hindu_epic": "On the field of Kurukshetra, Arjuna lowered his bow before the Kaurava army. Krishna spoke of dharma "
                  "and karma, and the Pandava brothers remembered Draupadi.",
    "christian_western": "The apostle preached the gospel after the crucifixion and the resurrection. In the cathedral "
                         "the bishop gave a sermon on salvation and baptism.",
    "islamic_mughal": "Akbar ascended the Mughal throne and issued a firman reforming the mansabdar system. Jahangir and "
                      "Aurangzeb ruled after him, and the khutba was read in every mosque.",
    "biography": "In his memoir he reminisces about his early life. The autobiography follows his achievements and "
                 "closes with a tribute to the legacy of his mentors.",
    "military_warfare": "The infantry regiment advanced under artillery fire while the cavalry held the flank. The siege "
                        "of the fortress ended when the battalion's tactics won the battle.",
    "historical_colonial": "The East India Company expanded through annexation and treaties. The Viceroy governed the "
                           "colony, and resistance against colonialism grew into rebellion.",
    "science_academic": "The hypothesis was tested in a laboratory experiment (Smith et al., 2019). The data showed the "
                        "catalyst changed the molecule, as the equation predicts.",
    "philosophy": "Kant argued that metaphysics needs a critique of reason. Against empiricism and rationalism he asked "
                  "how knowledge is possible, while Hegel developed the dialectic.",
    "self_help": "Habits are the compound interest of self-improvement. You can change your routine and build a growth "
                 "mindset; productivity and self-discipline beat procrastination.",
}


@pytest.mark.parametrize("genre", list(GENRE_SAMPLES))
def test_each_genre_is_detected(genre):
    res = GenreClassifier().classify(GENRE_SAMPLES[genre] * 3)
    assert res.genre == genre, res.report()


def test_genre_of_sample_book_and_fallback():
    g = GenreClassifier()
    assert g.classify(SAMPLE_TEXT).genre == "mystery_thriller"
    plain = g.classify("The weather was mild. He walked home and she said hello. " * 40)
    assert plain.genre in ("fiction", "nonfiction") and plain.method == "style"


def test_secondary_genre_reported():
    text = GENRE_SAMPLES["psychological_thriller"] * 3 + GENRE_SAMPLES["mystery_thriller"] * 2
    res = GenreClassifier().classify(text)
    assert res.genre == "psychological_thriller" and res.secondary == "mystery_thriller"


def test_pipeline_writes_paragraphs(P):
    res = P.summarize(SummaryRequest(BID, "chapter", 2, current_chapter=5))
    assert res.paragraphs and res.text == "\n\n".join(res.paragraphs)
    assert res.family == "fiction"


# ---------------------------------------------------------------------------------------------------------------
# parser: heading-less books, word-number headings, table of contents
# ---------------------------------------------------------------------------------------------------------------
from booksum.parser import parse_raw_text


def test_book_without_headings_is_split_into_sections():
    chs = parse_raw_text("Plain text with no chapter headings at all. " * 3000)
    assert len(chs) > 3 and all(c["title"].startswith("Section ") for c in chs)
    assert all(len(c["text"].split()) <= 3200 for c in chs)


def test_table_of_contents_is_not_a_chapter():
    toc = "Contents\nChapter One The Start ........ 1\nChapter Two The Middle    9\n\n"
    intro = "Introduction\n" + "This book explains things in plain words. " * 80
    body = ("\nChapter One The Start\n" + "Ana walked to the river and found a boat. " * 60
            + "\nCHAPTER TWO The Middle\n" + "Ben followed her because he feared the storm. " * 60)
    chs = parse_raw_text(toc + intro + body)
    assert [c["title"] for c in chs] == ["Introduction", "Chapter One: The Start", "Chapter Two: The Middle"]
    assert [c["number"] for c in chs] == [1, 2, 3]


def test_parts_restarting_chapters_are_all_kept():
    w = lambda t: (t + " ") * 60
    text = ("PART ONE\nCHAPTER ONE\n" + w("Theo arrived.") + "\nCHAPTER TWO\n" + w("He met her.")
            + "\nPART TWO\nCHAPTER ONE\n" + w("The trial began.") + "\nPART THREE\n" + w("Diary entry.")
            + "\nEPILOGUE\n" + w("Theo went home."))
    titles = [c["title"] for c in parse_raw_text(text)]
    assert titles == ["Part One · Chapter One", "Part One · Chapter Two", "Part Two · Chapter One", "Part Three",
                      "Epilogue"]


# ---------------------------------------------------------------------------------------------------------------
# cleaner
# ---------------------------------------------------------------------------------------------------------------
from booksum.cleaner import clean_pages


def test_cleaner_removes_front_back_matter_and_epigraphs():
    body = ("Theo walked into the Grove that morning. " * 40).strip()
    pages = (["THE SILENT PATIENT", "Copyright © 2019. All rights reserved. ISBN 978-1-250-30169-7",
              "CONTENTS\nPrologue\nPart One\nChapter One\nChapter Two\nChapter Three\nChapter Four",
              "If his lips are silent, he chatters with his fingertips.\n— SIGMUND FREUD, Introductory Lectures\n"
              "CHAPTER ONE\nShe stopped—Alicia Berenson was famous.\n" + body]
             + [body] * 20 + ["ACKNOWLEDGMENTS\nThanks to my agent.", "ABOUT THE AUTHOR\nBorn in Cyprus."])
    out, rep = clean_pages(pages)
    assert not out[1].strip() and not out[2].strip() and not out[-1].strip() and not out[-2].strip()
    assert "FREUD" not in out[3] and "Alicia Berenson was famous" in out[3]
    assert all(o.strip() for o in out[4:-2])
    assert rep.epigraphs == 1


def test_fiction_narration_with_could_is_not_rejected():
    ev = [Evidence("I could see that she was frightened, and I could hear her breathing.", 3, 10)]
    w = SummaryWriter(FakeLLM("The narrator sees that she is frightened and hears her breathing."), HashingEmbedder(),
                      PipelineConfig())
    res = w.write(ev, "Summarize.", target_words=12, family="fiction")
    assert res.mode == "llm", res.dropped


# ---------------------------------------------------------------------------------------------------------------------
# v8: leaked reasoning, cut-off answers, narrator, stage cap, blurb
# ---------------------------------------------------------------------------------------------------------------------
def test_writer_drops_leaked_reasoning_and_cut_off_tail():
    from booksum.writer import SummaryWriter, Evidence
    from booksum.backends import HashingEmbedder

    class Leaky:
        can_write = True

        def chat(self, system, user, **k):
            return ("They've provided detailed instructions - I need to be careful, using only the source notes.\n\n"
                    "First paragraph should cover the main setup.\n\n"
                    "Alicia shoots her husband Gabriel and stops speaking. Theo takes a job at the Grove to treat "
                    "her. Her trauma—her mother's")

    ev = [Evidence("Alicia shot her husband Gabriel and stopped speaking.", 1, 1, 1),
          Evidence("Theo took a job at the Grove so he could treat her.", 2, 1, 2)]
    res = SummaryWriter(Leaky(), HashingEmbedder()).write(ev, "Summarize.", target_words=30)
    text = " ".join(res.paragraphs)
    assert "instructions" not in text and "paragraph" not in text
    assert "mother's" not in text and text.endswith(".")
    assert "Gabriel" in text and "Grove" in text


def test_narrator_detected_from_how_others_address_them():
    from types import SimpleNamespace
    from booksum.pipeline import BookSummarizationPipeline
    from booksum.database import SQLiteRepository
    lines = ["I walked into the Grove and I waited for Diomedes.", "“Thanks for coming, Theo,” Diomedes said.",
             "I looked at the painting of Alicia. I wanted to know why Alicia killed Gabriel.",
             "“Theo, be careful with her,” Indira told me.", "I went home and I told Kathy about Alicia.",
             "“Are you all right, Theo?” Kathy asked.", "Alicia stared at the wall. I sat with Alicia for an hour."] * 3
    ctx = SimpleNamespace(req=SimpleNamespace(book_id="x"), boundary=SimpleNamespace(max_chapter=1),
                          rows={1: [{"text": t} for t in lines]})
    assert BookSummarizationPipeline(repo=SQLiteRepository(":memory:")).narrator(ctx) == "Theo"


def test_stage_cap_limits_model_calls():
    from booksum.writer import SummaryWriter, Evidence
    from booksum.backends import HashingEmbedder
    from booksum.config import PipelineConfig

    class Count:
        can_write, n = True, 0

        def chat(self, system, user, **k):
            Count.n += 1
            notes = user.split("SOURCE NOTES (in reading order):", 1)[1].split("\nTASK:", 1)[0]
            return " ".join(l.split("] ", 1)[-1] for l in notes.strip().split("\n")[:4])

    ev = [Evidence(f"Sentence {i} tells how Alicia and Theo talk about the painting in the Grove garden today.",
                   i // 10 + 1, 0, i) for i in range(600)]
    SummaryWriter(Count(), HashingEmbedder(), PipelineConfig(writer_max_stages=3)).write(ev, "Summarize.", target_words=200)
    assert Count.n <= 4          # 3 stages + 1 fuse


def test_blurb_is_a_summary_type():
    import run_pdf
    assert "blurb" in run_pdf.SUMMARY_TYPES and callable(run_pdf.summarize_blurb)

def test_appositive_for_person_missing_from_sentence_entities():
    """'Fritz, the eldest son, ...' must not crash when the extractor did not tag Fritz in this sentence
    (KeyError 'Fritz' on The Swiss Family Robinson)."""
    from types import SimpleNamespace
    from booksum.book_memory import MemoryBuilder
    extractor = SimpleNamespace(_resolve=lambda n: n if n == "Fritz" else None, kind={"Fritz": "person"})
    builder = MemoryBuilder()
    row = {"text": "Fritz, the eldest son, went ahead.", "entities": [], "sent_id": 7,
           "event_score": 0.0, "funcs": {}, "page_number": 1}
    builder.process_chapter(1, [row], extractor)
    fritz = builder.m.characters["Fritz"]
    assert fritz["first_seen"] == 1
    assert fritz["attrs"][0]["value"] == "the eldest son"
