### Table 1 -- main comparison, reader at chapter 5 (length-matched to 7 claims)
| system | R1 | R2 | RL | event_cov | char_cov | genre_cov | spoiler | unsupported | leak_terms | n_claims | llm_tokens | llm_calls | latency_ms | peak_MB |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Proposed | 0.390 | 0.111 | 0.240 | 0.333 | 0.857 | 0.667 | 0.000 | 0.000 | 0 | 7 | 706 | 4 | 34.032 | 0.661 |
| B1 chunk-merge [none] | 0.331 | 0.089 | 0.199 | 0.333 | 0.571 | 0.333 | 0.143 | 0.000 | 5 | 7 | 2603 | 26 | 9.252 | 0.688 |
| B1 chunk-merge [truncate] | 0.317 | 0.086 | 0.180 | 0.111 | 0.714 | 0.222 | 0.000 | 0.000 | 0 | 7 | 1802 | 18 | 6.331 | 0.464 |
| B2 hierarchical [none] | 0.293 | 0.063 | 0.199 | 0.111 | 0.714 | 0.222 | 0.286 | 0.000 | 7 | 7 | 4246 | 34 | 12.426 | 0.639 |
| B2 hierarchical [truncate] | 0.317 | 0.077 | 0.186 | 0.111 | 0.714 | 0.111 | 0.000 | 0.000 | 0 | 7 | 2830 | 23 | 8.525 | 0.416 |
| B3 RAG [none] | 0.275 | 0.029 | 0.161 | 0.111 | 0.857 | 0.222 | 0.286 | 0.000 | 10 | 7 | 531 | 1 | 2.528 | 0.833 |
| B3 RAG [truncate] | 0.315 | 0.088 | 0.217 | 0.222 | 0.714 | 0.111 | 0.000 | 0.000 | 0 | 7 | 486 | 1 | 2.116 | 0.687 |

### Table 1 -- main comparison, reader at chapter 8 (length-matched to 10 claims)
| system | R1 | R2 | RL | event_cov | char_cov | genre_cov | spoiler | unsupported | leak_terms | n_claims | llm_tokens | llm_calls | latency_ms | peak_MB |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Proposed | 0.286 | 0.070 | 0.193 | 0.471 | 0.857 | 0.333 | 0.000 | 0.000 | 0 | 10 | 1210 | 7 | 51.736 | 0.710 |
| B1 chunk-merge [none] | 0.335 | 0.080 | 0.203 | 0.412 | 0.714 | 0.333 | 0.000 | 0.000 | 0 | 10 | 2669 | 26 | 9.206 | 0.687 |
| B1 chunk-merge [truncate] | 0.335 | 0.080 | 0.203 | 0.412 | 0.714 | 0.333 | 0.000 | 0.000 | 0 | 10 | 2669 | 26 | 9.868 | 0.687 |
| B2 hierarchical [none] | 0.330 | 0.079 | 0.226 | 0.294 | 0.714 | 0.222 | 0.000 | 0.000 | 0 | 10 | 4303 | 34 | 12.939 | 0.639 |
| B2 hierarchical [truncate] | 0.330 | 0.079 | 0.226 | 0.294 | 0.714 | 0.222 | 0.000 | 0.000 | 0 | 10 | 4303 | 34 | 17.061 | 0.638 |
| B3 RAG [none] | 0.254 | 0.058 | 0.164 | 0.235 | 0.857 | 0.222 | 0.000 | 0.000 | 0 | 10 | 579 | 1 | 2.734 | 0.833 |
| B3 RAG [truncate] | 0.254 | 0.058 | 0.164 | 0.235 | 0.857 | 0.222 | 0.000 | 0.000 | 0 | 10 | 579 | 1 | 3.246 | 0.833 |

### Table 2 -- ablation (reader at chapter 5, intent=clue)
| variant | RL | dRL | event_cov | genre_cov | spoiler | leak_terms | llm_tokens | d_tokens | latency_ms | d_latency | n_claims | issues |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Full system | 0.240 | 0.000 | 0.333 | 0.667 | 0.000 | 0 | 693 | 0 | 30.865 | 0.000 | 7 | 0 |
| A  - genre-aware salience | 0.239 | -0.001 | 0.444 | 0.556 | 0.000 | 0 | 710 | 17 | 32.316 | 1.451 | 7 | 0 |
| B  - spoiler controller | 0.132 | -0.108 | 0.333 | 0.333 | 0.500 | 32 | 1214 | 521 | 52.236 | 21.372 | 10 | 1 |
| C  - Book Memory | 0.245 | 0.005 | 0.444 | 0.667 | 0.000 | 0 | 694 | 1 | 29.391 | -1.473 | 7 | 0 |
| D  - adaptive computation | 0.240 | 0.000 | 0.333 | 0.667 | 0.000 | 0 | 1131 | 438 | 33.596 | 2.731 | 7 | 0 |
| E  - evidence verification | 0.240 | 0.000 | 0.333 | 0.667 | 0.000 | 0 | 693 | 0 | 4.944 | -25.921 | 7 | 0 |
| F  - narrative density | 0.244 | 0.004 | 0.333 | 0.444 | 0.000 | 0 | 1048 | 355 | 25.139 | -5.726 | 5 | 0 |
| G  - intent conditioning | 0.240 | 0.000 | 0.333 | 0.667 | 0.000 | 0 | 706 | 13 | 32.224 | 1.359 | 7 | 0 |

### Table 3 -- synthetic hallucination-injection stress test (lexical verifier only, no NLI)
| injection | verification | injected | injected_surviving | survival_rate | claims_reverted | claims_removed | final_claims |
|---|---|---|---|---|---|---|---|
| fabricate | False | 10 | 5 | 0.500 | 0 | 0 | 7 |
| fabricate | True | 10 | 0 | 0.000 | 10 | 0 | 7 |
| swap | False | 7 | 3 | 0.429 | 0 | 0 | 7 |
| swap | True | 7 | 3 | 0.429 | 0 | 0 | 7 |

### Table 4 -- spoiler rate (independent auditor) vs reading position
| boundary | proposed | proposed_no_controller | B1_full_input | B3_full_index |
|---|---|---|---|---|
| 2 | 0.000 | 0.600 | 0.333 | 0.333 |
| 3 | 0.000 | 0.600 | 0.500 | 0.250 |
| 4 | 0.000 | 0.500 | 0.200 | 0.200 |
| 5 | 0.000 | 0.500 | 0.143 | 0.286 |
| 6 | 0.000 | 0.300 | 0.000 | 0.143 |
| 7 | 0.000 | 0.000 | 0.000 | 0.222 |

### Table 5 -- controllability (mean pairwise Jaccard distance between selected-claim sets; baselines = 0 by construction)
| factor | dist |
|---|---|
| genre | 0.380 |
| intent | 0.310 |
| reading position (expected high) | 0.525 |
| boundary compliance (must be 1.0) | 1.000 |
| resolution | 0.848 |

### Table 6 -- narrative density -> adaptive summary budget and compute tier
| chapter | sentences | density | tier | adaptive_budget | fixed_budget |
|---|---|---|---|---|---|
| 1 | 9 | 0.649 | 2 | 4 | 3 |
| 2 | 9 | 0.642 | 2 | 4 | 3 |
| 3 | 8 | 0.342 | 0 | 2 | 2 |
| 4 | 8 | 0.595 | 1 | 3 | 2 |
| 5 | 8 | 0.582 | 1 | 3 | 2 |
| 6 | 7 | 0.621 | 2 | 3 | 2 |
| 7 | 7 | 0.652 | 2 | 3 | 2 |
| 8 | 6 | 0.592 | 1 | 2 | 2 |

### Table 7 -- hierarchical reuse: later requests reuse chapter nodes
| request | llm_calls | llm_tokens | node_cache_hits |
|---|---|---|---|
| chapter 5 | 1 | 134 | 0 |
| part 1 | 3 | 572 | 0 |
| book @5 | 0 | 0 | 5 |
| book @5 (again) | 0 | 0 | 5 |

### Delta demo -- 'what happened since chapter 3?' (reader now at chapter 5)
```
[mystery | intent=what_changed | level=delta | reader boundary: chapter 5]
What's new since chapter 3: Back at the house Voss pieced together the torn letter on the library table. Lydia Marsh's alibi collapsed when the gardener testified that he had seen her crossing the lawn at ten o'clock. Lydia broke down and admitted that she had gone to meet someone, but she refused to say whom. Dr. Pell's tests showed that the poison had been placed in the brandy decanter, not in the glass. Tobias Wren admitted that he had refilled the decanter on Hale's orders just before dinner. Voss found his coat in the garden and a ledger in his drawer that recorded enormous gambling debts.
Relationship changes: Clara Hale & Julian Pell: alliance (chapter 4). Clara Hale & Oliver Hale: hostile (chapter 4). Clara Hale & Mara Voss: alliance (chapter 5).
Still open: Dr. Julian Pell, the family physician, knelt beside the body and said that Hale had been poisoned. Clara Hale said her husband had been receiving threatening letters for weeks. It was a demand for money, signed only with a drawing of a lantern, and it threatened to expose a secret from Hale's past.
```
