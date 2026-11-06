"""CLI demo.  `python main.py demo` runs every major function on the bundled sample book.
Version B:  python main.py demo --generator google/flan-t5-base --embedder sbert --nli"""
from __future__ import annotations
import argparse, json
from booksum.backends import HashingEmbedder, ExtractiveGenerator
from booksum.config import PipelineConfig
from booksum.database import SQLiteRepository
from booksum.pipeline import BookSummarizationPipeline
from booksum.sample_data import SAMPLE_META, SAMPLE_TEXT
from booksum.schema import SummaryRequest
from booksum.spoiler_controller import SpoilerViolation

BID = SAMPLE_META["book_id"]


def make_pipeline(args):
    repo = SQLiteRepository(args.db)
    emb, gen, nli = HashingEmbedder(), ExtractiveGenerator(), None
    if getattr(args, "embedder", "hashing") == "sbert":
        from booksum.backends import SBertEmbedder
        emb = SBertEmbedder()
    if getattr(args, "generator", None):
        from booksum.backends import HFGenerator
        gen = HFGenerator(args.generator)
    if getattr(args, "nli", False):
        from booksum.evidence_verifier import NLIVerifier
        nli = NLIVerifier()
    p = BookSummarizationPipeline(repo, PipelineConfig(), emb, gen, nli)
    if args.reingest or not repo.load_memory(BID):
        p.ingest(SAMPLE_META, SAMPLE_TEXT)
    return p


def show(title, res, evidence=False):
    print(f"\n=== {title} ===")
    print(res.text)
    if res.sections and res.request.level != "delta":
        for k, v in res.sections.items():
            print(f"  - {k}: {len(v)} claim(s)")
    if res.open_threads:
        print("  open threads:", " | ".join(t[:70] for t in res.open_threads[:2]))
    if res.character_cards:
        for c in res.character_cards[:3]:
            print("  card:", c)
    if res.issues:
        print("  consistency issues:", [i["rule"] for i in res.issues])
    if evidence:
        for c in res.claims[:3]:
            r = c.refs[0] if c.refs else {}
            print(f"  evidence: ch.{r.get('chapter')} p.{r.get('pages')} [{r.get('how')}] verified={c.verified} support={c.support}")
    print(f"  cost: llm_calls={res.cost.get('llm_calls')} llm_tokens={res.cost.get('llm_tokens')} latency={res.latency_s*1e3:.1f}ms")


def demo(args):
    p = make_pipeline(args)
    R = lambda **kw: p.summarize(SummaryRequest(BID, **kw))
    show("Chapter 2 summary (reader at ch.5)", R(level="chapter", target=2, current_chapter=5), evidence=True)
    show("Page 4 summary", R(level="page", target=4, current_chapter=5))
    show("Part 1 summary", R(level="part", target=1, current_chapter=5))
    show("Book-so-far, SPOILER-FREE (reader at ch.5)", R(level="book", current_chapter=5), evidence=True)
    show("Full book (boundary_mode=full)", R(level="book", boundary_mode="full"))
    show("Genre override: romance salience on the same text", R(level="book", current_chapter=5, genre_override="romance"))
    show("Intent: character-focused", R(level="book", current_chapter=5, intent="character"))
    show("Intent: clue-focused", R(level="book", current_chapter=5, intent="clue"))
    show("Intent: quick recap", R(level="book", current_chapter=5, intent="quick_recap"))
    R(level="book", current_chapter=3, user_id="alice", update_reader_state=True)
    show("What changed since my last session? (3 -> 5)", R(level="delta", current_chapter=5, user_id="alice", update_reader_state=True))
    print("\n=== Spoiler guard: asking for chapter 7 while reader is at chapter 5 ===")
    try:
        R(level="chapter", target=7, current_chapter=5)
    except SpoilerViolation as e:
        print("  blocked:", e)
    print("\n=== Book Memory snapshot at chapter 5 (relationship graph) ===")
    mv = p._memview(BID, 5)
    for e in mv.mem.graph.changes(0, 5):
        print("  ", e["pair"], e["type"], "ch.", e["chapter"])
    print("  characters known:", list(mv.characters()))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["demo", "summarize"], nargs="?", default="demo")
    ap.add_argument("--db", default=":memory:")
    ap.add_argument("--reingest", action="store_true")
    ap.add_argument("--generator", default=None, help="HF model id, e.g. google/flan-t5-base or Qwen/Qwen2.5-1.5B-Instruct")
    ap.add_argument("--embedder", default="hashing", choices=["hashing", "sbert"])
    ap.add_argument("--nli", action="store_true")
    ap.add_argument("--level", default="book"); ap.add_argument("--target", default=None)
    ap.add_argument("--chapter", type=int, default=None); ap.add_argument("--intent", default="default")
    ap.add_argument("--mode", default="spoiler_free")
    a = ap.parse_args()
    if a.cmd == "demo":
        demo(a)
    else:
        p = make_pipeline(a)
        tgt = int(a.target) if a.target and a.target.isdigit() else a.target
        show("summary", p.summarize(SummaryRequest(BID, a.level, tgt, a.intent, a.mode, a.chapter)), evidence=True)
