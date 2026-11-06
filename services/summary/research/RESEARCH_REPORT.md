# Research report: Progressive, spoiler-controlled, genre-salient book summarization

**Reading guide / honesty note.** Literature entries marked ✔ were checked through search during this session. Entries marked ◦ are cited from memory (arXiv ids given) and **must be re-checked** (title, venue, numbers) before going in a paper. I did not include results numbers for papers I could not re-verify. Everything about *our* results is from the bundled single-book demo and validates the mechanisms, not superiority.

---
## PART 1 — Literature review (condensed)

| Paper (year) | Problem / method | Limitation relevant to us | Our delta |
|---|---|---|---|
| ◦ Wu et al., *Recursively Summarizing Books with Human Feedback* (2021, arXiv 2109.10862) | Recursive task decomposition: summarize chunks, then summaries of summaries (GPT-3 + RL/BC) | Fixed decomposition, no memory, no evidence trace, expensive, no reader position | Density-weighted pyramid, inherited salience, evidence verifier |
| ◦ Kryściński et al., *BookSum* (2021, arXiv 2105.08209) | Dataset with paragraph/chapter/book-level summaries | Gold summaries are whole-book spoilery; no reader-position or genre annotations | Custom annotation layer (Part 14) |
| ◦ Chang et al., *BooookScore* (ICLR 2024, arXiv 2310.00785) | Coherence metric for book-length LLM summaries; hierarchical merging vs incremental updating | Coherence only; no factuality, no spoilers | Use as coherence metric; add faithfulness + spoiler metrics |
| ◦ Kim et al., *FABLES* (2024, arXiv 2404.01261) | Human claim-level faithfulness annotation of LLM book summaries; finds unfaithful claims, omission of central events, bias to the end of the book | Annotation is expensive; claim checkers weak | Claim-level verification at generation time; our spoiler metric is the same claim-level idea |
| ◦ Sarthi et al., *RAPTOR* (ICLR 2024, arXiv 2401.18059) | Recursive clustering+summarization tree used as retrieval index | Not reader-bounded, no memory of entities | Reader-bounded tree + memory |
| ◦ Edge et al., *GraphRAG* (2024, arXiv 2404.16130) | Entity graph + community summaries for query-focused global summarization | Static corpus-level graph; no temporal/position stamping | Chapter-stamped graph, snapshot at any position |
| ✔ Wilmot & Keller, *Memory and Knowledge Augmented LMs for Inferring Salience in Long-Form Stories* (EMNLP 2021, aclanthology 2021.emnlp-main.65) | Unsupervised event salience via surprise (Barthes cardinal functions); adds KB + memory; evaluated on Shmoop chapter-aligned summaries | Genre-agnostic; salience not conditioned on user/genre | Genre/intent-conditioned salience; their Shmoop alignment is a usable salience gold source |
| ✔ Saxena & Keller, *Select and Summarize: Scene Saliency for Movie Script Summarization* (2024, arXiv 2404.03561) | Two-stage: pick salient scenes, summarize only those; QA-based eval | Not genre/intent conditioned, no reader bound | Close precedent for "cheap select → expensive summarize" |
| ✔ Sterner et al., *Contrastive Learning with Narrative Twins for Modeling Story Salience* (2026, arXiv 2601.07765) | Learned story embeddings for salience | Short narratives/plot summaries | Possible learned replacement for our lexical φ |
| ✔ Liu et al., *GUMsley: Evaluating Entity Salience in Summarization for 12 English Genres* (2024, arXiv 2401.17974) | Entity-salience evaluation across genres, incl. fiction | Shows models do poorly on fiction (entity hallucination in some systems); entity-level only | Motivates genre-conditioned evaluation; supports "genre matters" premise |
| ✔ IMECS 2018 abstract paper on *reading-progress-dependent abstracts* (iaeng.org IMECS2018_pp254-259) | Frames progress-dependent abstract as query-focused + update summarization with spoiler concerns | Small-scale, no LLM, no verification | **Prior art for Novelties 1–2** |
| ✔ Patents US 9,218,320; US 9,495,344; US 8,434,001 (e-book progress-marker summaries) | Progress markers → character/content summaries up to reading position | Patent claims, not evaluated research | **Prior art (commercial)** |
| ✔ Google Technical Disclosure, *Providing Spoiler-free Entity Information for Narrative Media Based on Viewing Progress* (Sep 2025, tdcommons dpubs_series/8646) | Facts stamped with progress points; retrieve only facts before current progress; LLM synthesizes | Entity lookup, not summaries; no evaluation | **Very close to our Novelty 1 + 4 retrieval-level design** |
| ✔ Amazon Kindle "Story So Far" recaps (US rollout reported June 2026) | Product: spoiler-aware recap up to current position | Proprietary, no technical description | Product prior art; no published method |
| ◦ Wan & McAuley, *Fine-Grained Spoiler Detection from Large-Scale Review Corpora* (ACL 2019, arXiv 1905.13416) | Detect spoiler sentences in reviews | Detection, not prevention in generation | Prevention by construction |
| ◦ Lewis et al., RAG (2020, 2005.11401); Liu et al., *Lost in the Middle* (2023, 2307.03172) | Retrieval; long-context position bias | – | Justifies retrieval over full-context |
| ◦ Laban et al. *SummaC* (TACL 2022, 2111.09525); Zha et al. *AlignScore* (ACL 2023, 2305.16739) | NLI/alignment factual-consistency scorers | Sentence-level premise limits on long docs | Plug into `NLIVerifier` / evaluation |
| ◦ Schuster et al., *CALM* (NeurIPS 2022, 2207.07061); Graves, *ACT* (2016, 1603.08983) | Adaptive computation inside a model | Token/layer-level, not document-level | We do **document-level** compute routing by narrative density |
| ◦ Beltagy et al. *Longformer/LED* (2020, 2004.05150); Guo et al. *LongT5* (2022, 2112.07916); Zhang et al. *PEGASUS* (2020, 1912.08777); Lewis et al. *BART* (2020, 1910.13461); Chung et al. *FLAN* (2022, 2210.11416) | Model families | – | Model choice below |
| ◦ Fan et al. (2018, 1711.05217); He et al. *CTRLsum* (2020, 2012.04281) | Controllable summarization via length/keywords/prompts | Control by input tokens, not by information-salience profiles | Profile-level salience control |
| ◦ Chaturvedi et al. (AAAI 2016); Iyyer et al. (NAACL 2016); Bamman et al. *LitBank* (NAACL 2019) / BookNLP | Evolving character relationships; literary NER/coref | – | Source of real extraction modules for Version B |
| ◦ Kočiský et al., *NarrativeQA* (TACL 2018, 1712.07040); Chen et al., *SummScreen* (ACL 2022, 2104.07091) | Narrative QA; screenplay summarization | – | Evaluation data |

Search coverage caveat: I ran three targeted searches (spoiler-aware/progress-aware, genre-aware salience). A full systematic review (Semantic Scholar/ACL Anthology queries per topic, 2020–2026) is still needed before submission, especially on *genre-conditioned summarization* and *update/incremental summarization*.

## PART 2 — Limitations of existing systems
Chunk→summarize→merge loses cross-chunk entities; recursive summarization compounds omissions and costs O(book) tokens per request; LLM book summaries contain unfaithful claims and omit central events (FABLES); position-agnostic generators leak future events; "prompt-only" spoiler avoidance cannot be guaranteed because future text is in context; salience is genre-agnostic (a clue and a landscape paragraph get equal treatment).

## PART 3 — Research gap (defensible version)
Position-aware recaps exist (patents, a 2018 workshop-level paper, a 2025 Google disclosure, a 2026 Kindle product). What I could **not** find in the searched literature is a *published, evaluated* framework that jointly (i) enforces a reader boundary architecturally across retrieval, memory *and* verification, (ii) conditions information salience on genre×intent, (iii) allocates compute and length by narrative density, and (iv) audits claims with an independent boundary-aware spoiler/faithfulness metric. The gap is the **combination + evaluation protocol**, not the individual ideas.

## PART 4 — Architecture (improvements over your sketch)
```
 Application DB ──► BookRepository ──► [offline ingest] parse → annotate → chunk-index → Book Memory (chapter-stamped)
                                             │
 request(position, level, intent) ──► SpoilerController ──► BoundedBookView + pruned Memory(k)     ← only handles downstream sees
                                             │
        density D_c, tier_c  ◄── cheap stage-1 scores (no model)             
                                             ▼
   per chapter: salience S(s | genre,intent,memory) → page retained-buffers → MMR @ budget b(D) → memory coverage repair
                                             ▼
   tier 0: extractive │ tier 1: generator on selected │ tier 2: generator + memory context + NLI
                                             ▼
   evidence verifier (retrieval within boundary) → revert/drop → node cache
                                             ▼
   compose(part, book; density-weighted quotas, inherited scores) → consistency R1–R6 → render (genre sections)
```
Changes vs your sketch: (1) the spoiler boundary sits **first** (before density, memory, retrieval) and Book Memory is *pruned*, so future facts are not even resident; (2) verification is provenance-independent and boundary-bounded; (3) chapter nodes are cached and reused by part/book/delta requests; (4) density uses fixed saturating transforms so D(c) never depends on later chapters.

## PART 5/6 — Components and math
* **Spoiler boundary.** `Boundary(k, page)`; predicate `A(c,p) = c<k ∨ (c=k ∧ p≤page)` compiled to SQL; `BoundedBookView` raises `SpoilerViolation`; `Memory.pruned(k)` removes later facts. Difference from "don't spoil" prompts: with a prompt the future text is in the model's context and compliance is probabilistic; here the generator's *input set* is provably ⊆ allowed text (tests: `test_view_blocks_future_chapter`, `test_retriever_never_returns_future…`, `test_pruned_memory…`). Residual leak channels (honest list): parametric knowledge of a famous book in an LLM backend; genre/metadata fields; user-supplied text; book length via metadata (we hide total_pages in the view).
* **Salience.** `S(s)=0.8·E + 0.5·w_c·C + 0.4·w_n·N + 0.3·R + 1.5·tanh(Σ_f g_f(genre)·u_f(intent)·φ_f(s))` with E event strength, C memory centrality of mentioned characters, N entity novelty, R narrative role, φ_f function scores. Weights are hand-set defaults → **learn them** (logistic regression/LTR on Shmoop-aligned or custom salience labels) before claiming genre-awareness.
* **Density.** `D = Σ_j w_j·x_j/(x_j+k_j)` over event rate, revelation/turning rate, conflict rate, new-entity rate, semantic change (1−cos to prior centroid), relationship rate, genre-weighted mass. Budget `b = max(1, round(r·n·(0.5+1.5D)))`; tier = 0/1/2 by thresholds (0.40, 0.60) — calibrate on held-out books.
* **Pyramid without compounding loss.** Each level selects by *inherited sentence-level salience* (never re-scored from compressed text); page-level retained buffers (top ≥50%) feed the chapter; quotas `∝ (0.3+D_c)·√|claims_c|` (largest remainder, ≥1 per child); memory coverage repair re-inserts the top sentence and the best sentence for new major characters via bounded retrieval; R6 re-inserts very important forgotten events (capped 15%).
* **Evidence.** `support = 0.7·containment + 0.3·cos` over 1–2-sentence windows of boundary-bounded retrieved chunks + proper-name check; optional NLI entailment. Failed claim → revert to source sentence → else drop.
* **Delta.** `Δ(lo,hi)` = salience-selected sentences from chapters (lo,hi] ∪ new characters ∪ typed relationship changes ∪ threads opened/resolved, with carried-over open threads; ReaderState persisted.

## PART 7–11 — Code, deps, data, execution
See project tree (`README.md`), `requirements.txt`, `booksum/sample_data.py` (original demo book + gold), `python main.py demo`.

## PART 12–15 — Evaluation, baselines, ablations, results
Metrics implemented: ROUGE-1/2/L (own), BERTScore (optional), event/character/genre-item coverage, spoiler rate and unsupported rate (independent full-book auditor), future-only-term leak probe, injection-survival stress test, controllability (Jaccard), tokens/calls/latency/peak-MB. Baselines B1–B3 (+ truncate variants). Ablations A–G. Results from this run (`results/experiment_results.md`, one 8-chapter book, extractive back-end):

| Finding | Evidence | Status |
|---|---|---|
| Boundary compliance = 100%, spoiler 0.000 at every position | Table 4 + 9 unit tests; baselines using the full book: 0.14–0.50; controller removed: up to 0.60 | Holds **by construction**; trivially true for any hard truncation (B*-truncate also 0) |
| Adaptive tiers cut LLM-equivalent tokens ≈ 39% (693 vs 1131) at identical text | Table 2 row D | Proxy cost; real saving needs a real LLM |
| Density-based budgets give low-density ch.3 (8 sentences) 2 claims, high-density ch.1 (9 sentences) 4 | Table 6 | Mechanism works; benefit on quality **not shown** |
| Verifier removes 10/10 fabricated-entity injections, **0/7 entity-swap injections** | Table 3 | Lexical verifier is insufficient; swaps need NLI/QA verification (Version B) |
| Quality (ROUGE/coverage) vs baselines | Table 1 | **No consistent win**: better at ch.5, slightly worse at ch.8; n=1 book, tiny gold. Not evidence |
| Genre / intent change selected content (Jaccard distance 0.38 / 0.31) | Table 5 | Shows controllability; does not show the changes are *correct* |
| Memory ablation ≈ no change | Table 2 row C | Expected on an 8-chapter book; needs long books |
| Latency: proposed 34 ms vs 2–12 ms for baselines | Table 1 | Verification dominates wall-clock (25 ms of 31 in ablation E); optimize/batch |

Known heuristic weaknesses seen during testing: relation cue "uncle" produced a false Voss–Oliver "family" edge; open-thread detection returns noisy threads; single-token sentence-initial names (e.g. "Marlow") are treated as places only if seen mid-sentence. These motivate replacing `extraction.py` with BookNLP/LLM extraction in Version B.

## Model choice (Version A / B)
A: no neural generator — isolates framework effects; hashing embeddings are stateless (no future-vocabulary leakage through IDF). B: FLAN-T5-base (250M, instruction-tuned, cheap, 512-token inputs fit our 1-sentence claim rewriting) or Qwen2.5-1.5B/3B-Instruct for fluent rewriting; all-MiniLM-L6-v2 embeddings; DeBERTa NLI cross-encoder for verification. BART/PEGASUS need fine-tuning and 1–2k-token limits (poor fit for sentence-level 1:1 claims); LED/LongT5 handle long inputs but defeat the purpose (we avoid long inputs); 7B+ models are an upper-bound comparison, not the default. 1:1 sentence realization keeps claim→evidence traceability; fusion generation reads better but weakens it (ablate this).
Vector index: brute-force matrix product over per-boundary SQL-filtered chunks is exact and boundary-safe for ≤10⁵ chunks; FAISS/Chroma only if you add per-boundary partitioned indices (post-filtering an ANN index would *not* be architecturally safe).

## PART 14 — Datasets
Public: BookSum (chapter/book), NarrativeQA (stories, QA), Shmoop chapter summaries (Wilmot & Keller alignment), SummScreen, LitBank/BookNLP (entities, coreference, events), GovReport/arXiv-PubMed (long-document sanity), FABLES annotations (faithfulness). **A custom set is necessary**: no public corpus has reader-position-conditioned gold. Schema: `book_id, chapter, genre(+secondary), reader_position, gold_summary_up_to_position, important_events[{id, chapter, page, type}], important_characters, relationship_changes[{pair, chapter, type}], spoiler_items[{text, first_chapter}], narrative_density (human 1–5), genre_salient_items[{function, text}], intent_gold{intent: summary}`. Derive position-conditioned gold by truncating chapter-aligned summaries (Shmoop/SparkNotes-style, licence permitting) and have 2+ annotators label spoiler items; report agreement.

## PART 16 — Novelty validation
| Proposed feature | Existing research | Overlap | Gap | Strength |
|---|---|---|---|---|
| N1 Retrieval-level spoiler boundary | Patents; Google 2025 disclosure (progress-stamped facts); IMECS 2018; Kindle Story So Far | **High** (concept) | Formal guarantee over retrieval+memory+verification, independent spoiler-rate metric, comparison against prompt-only | **MEDIUM** (LOW as a bare idea) |
| N2 Reader-progress delta / "since last session" | Patents (progress markers); IMECS 2018 frames as update summarization | High | Evaluated delta with state (characters, relations, threads) and a delta benchmark | **LOW–MEDIUM**; product feature unless benchmarked |
| N3 Genre-aware salience | GUMsley (genre salience eval); Wilmot & Keller (generic salience); CTRLsum (control) | Partial | No work found that learns/evaluates genre-conditioned *narrative-function* salience for book summaries | **MEDIUM–HIGH if learned & validated**; LOW as hand-set lexicons |
| N4 Book Memory / character graph | Chaturvedi 2016, Iyyer 2016, BookNLP, GraphRAG, Wilmot & Keller memory | High (components) | Chapter-stamped, position-snapshotable memory used for consistency checking in generation | **MEDIUM** |
| N5 Summary pyramid | Wu 2021, RAPTOR, hierarchical merging | High | Inherited-score composition + retained buffers + density quotas with measured loss | **LOW–MEDIUM** |
| N6/N9 Adaptive computation & density-based length | CALM/ACT (token-level), Select-and-Summarize (saliency selection) | Partial | Document-level routing by a *narrative* density; measured quality/cost frontier | **MEDIUM–HIGH** (needs real-LLM cost curves) |
| N7 Evidence-backed verification | FABLES, SummaC, AlignScore, attributed QA | High | Boundary-bounded verification as a spoiler *and* faithfulness filter; our lexical verifier misses entity swaps | **LOW–MEDIUM** |
| N8 Intent-controlled summarization | CTRLsum, query-focused summarization | High | Salience-profile intents on long fiction | **LOW** (product feature) |
| N10 Cross-chapter consistency checks | Entity-tracking/coherence work; BooookScore | Partial | Rule/memory checks inside generation loop | **MEDIUM** |
| **Combination N1+N3+N6+N7 with joint evaluation** | Not found in searches | – | Unified benchmark & ablations | **MEDIUM–HIGH** (strongest paper angle) |

Product features (label honestly): intent modes, delta recap UI, page/chapter selector, evidence display.

## PART 16 — Candidate contributions (claim only if experiments support)
1. A boundary-bounded summarization architecture with an independent *claim-level spoiler/faithfulness audit* (metric + benchmark).
2. Learned genre×intent narrative-function salience, validated against human salience judgments.
3. Narrative-density routing that reduces LLM tokens at matched quality (cost–quality Pareto).
4. Position-stamped Book Memory enabling delta recaps and consistency checks, evaluated for contradiction/omission reduction.

## PART 17 — Limitations / future work
Heuristic extraction; hand-set weights; single demo book; extractive Version A cannot show abstractive faithfulness; lexical verifier misses entity swaps; boundary does not stop LLM parametric knowledge of famous books (use unpublished/obscure or name-masked books for tests); density thresholds uncalibrated; consistency rules shallow; no human evaluation yet.

## PART 18 — Path to a paper
1. Replace heuristics: BookNLP/LLM event+character extraction; learn S weights and density thresholds on train books. 2. Build the custom benchmark (Part 14) on ≥40 books/5 genres incl. unpublished or masked texts. 3. Run Version B (FLAN-T5/Qwen) vs LLM-RAG-prompt-only-spoiler baseline; add human spoiler/faithfulness/usefulness evaluation (≥3 raters). 4. Report cost–quality curves, ablations A–G with bootstrap CIs. 5. Venue fit: EMNLP/ACL Findings, NLP4Prog/Wordplay/CMCL-style workshops, or demo track for the system.

---
### FINAL RECOMMENDED RESEARCH TITLE
*Where the Reader Stands: Position-Bounded, Genre-Salient and Density-Adaptive Summarization of Book-Length Fiction*

### RESEARCH PROBLEM STATEMENT
Given a book B, a reader position p, an intent u and a compute budget, produce a faithful, coherent summary using only content ≤ p, selecting information by genre- and intent-conditioned narrative salience and spending computation in proportion to narrative density — while quantifying spoiler leakage, faithfulness and cost.

### CORE CONTRIBUTIONS (conditional on validation)
(1) boundary-bounded architecture + claim-level spoiler audit; (2) learned genre×intent salience; (3) density-adaptive routing/budgeting; (4) position-stamped memory for delta recaps and consistency.

### EXPERIMENTAL PLAN
Part 12–15 + Part 18 steps 1–5; primary endpoints: spoiler rate, claim faithfulness (human + AlignScore), event/genre-item coverage, tokens at matched quality.

### EXPECTED NOVELTY CLAIM
"First *evaluated* framework unifying retrieval-level reader boundaries, genre-conditioned salience and narrative-density compute allocation for book summarization" — to be stated only after the literature search is completed systematically and experiments hold; do **not** claim novelty for progress-aware recaps per se.
