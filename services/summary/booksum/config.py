from __future__ import annotations
from dataclasses import dataclass, asdict


@dataclass
class PipelineConfig:
    # segmentation
    # One chunk ~= one printed page. 400 words instead of the old 55 cuts the number of chunks (and embeddings,
    # DB rows, retrieval candidates) by ~7x and gives the verifier and the writer real context per chunk.
    page_words: int = 400
    pages_per_section: int = 2
    n_parts: int = 2
    # component switches (used for the ablation study)
    use_genre: bool = True        # genre-aware salience
    use_spoiler: bool = True      # retrieval-level spoiler boundary
    use_memory: bool = True       # Book Memory (centrality, novelty, repair, consistency)
    use_adaptive: bool = True     # tiered computation
    use_evidence: bool = True     # evidence verification stage
    use_density: bool = True      # narrative-density-based budgets
    use_intent: bool = True       # intent conditioning
    use_main_idea: bool = True    # similarity-to-centroid ("main idea") term in salience
    use_coverage: bool = True     # five-question (who/what/why/how/so-what) coverage during selection
    use_llm_genre: bool = True    # ask the model to break a tie when keyword genre detection is uncertain
    # budgets
    base_ratio: float = 0.30      # fraction of sentences kept at chapter level before density scaling
    min_sentences: int = 3        # even a short chapter keeps enough context to make sense (golden rule 8)
    max_chapter_sentences: int = 40   # hard cap on evidence sentences per chapter handed to the writer
    # tiers: density < t0 -> tier0 (extractive only); < t1 -> tier1; else tier2
    tier_thresholds: tuple = (0.40, 0.60)
    # retrieval / verification
    top_k_retrieval: int = 4
    verify_threshold: float = 0.60
    mmr_lambda: float = 0.5
    # old behaviour: rewrite every selected sentence separately with the generator. Off by default because the
    # paragraph writer (booksum.writer) now does the rewriting in one pass per section.
    sentence_rewrite: bool = False
    # paragraph writer
    writer_max_input_words: int = 2200   # evidence words per LLM call; bigger inputs are summarised in stages
    writer_max_stages: int = 3           # cap on staged calls per section (0 = no cap). Extra evidence is thinned,
                                         # keeping the most central sentences of every chapter. Fewer calls = faster.
    writer_support_threshold: float = 0.35  # min share of a written sentence's content words found in the evidence
    writer_min_keep_ratio: float = 0.5   # if fewer written sentences survive verification, fall back to extractive
    writer_temperature: float = 0.0      # 0 = greedy decoding (most faithful)

    def tag(self) -> str:
        return ",".join(f"{k}={int(v) if isinstance(v, bool) else v}" for k, v in asdict(self).items()
                        if k.startswith("use_"))