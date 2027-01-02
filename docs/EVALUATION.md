# Duplicate detection evaluation

CodeGuard labels duplicate findings as `potential`, not confirmed errors. The small labeled corpus in [`tests/unit/duplicate-corpus.test.ts`](../tests/unit/duplicate-corpus.test.ts) exists to keep both correct detections and known failure modes visible. It is synthetic and author-written. It is not an independent benchmark and does not estimate performance on real repositories.

## Dataset

The corpus contains **14 labeled pairs** of small source snippets. Each pair is analyzed as two files, with the second file marked changed, using default settings and checks enabled. A pair is labeled **positive** when the two snippets intentionally contain the same business rule or logic that should be reused, and **negative** when similar syntax serves a different purpose or is too trivial to flag.

| Label                                                   | Language | Pair                                                        | Intended outcome |
| ------------------------------------------------------- | -------- | ----------------------------------------------------------- | ---------------- |
| Copy in a second checkout                               | TS       | Identical pricing calculation in two files                  | Flag             |
| Copy with a comment                                     | TS       | Same body with an added comment                             | Flag             |
| Renamed variable                                        | TS       | Same body with `selected` renamed to `valid`                | Flag             |
| Changed numeric rate                                    | JS       | Same calculation with `0.9` changed to `0.8`                | Flag             |
| Same Python calculation                                 | Python   | Identical pricing statements                                | Flag             |
| Same Go calculation                                     | Go       | Identical Go pricing statements                             | Flag             |
| Same route via helper alias                             | TS       | Endpoint differs only by helper name `serialize` → `encode` | **Miss**         |
| Independent shipping and tax teams with identical rules | TS       | Identical calculation owned by unrelated rules              | **False alarm**  |
| Separate API routes                                     | TS       | Endpoint path string changes `/orders` → `/invoices`        | No flag          |
| Separate conversion helpers                             | TS       | `roundCents` → `convertCurrency`                            | No flag          |
| Different data fields                                   | TS       | `row.price` → `row.stock`                                   | No flag          |
| Different arithmetic                                    | TS       | `*` → `+`                                                   | No flag          |
| Trivial getters                                         | TS       | `return rows.length`                                        | No flag          |
| Python with comments padding two statements             | Python   | Long comments around two statements                         | No flag          |

The test asserts the exact miss and false-alarm lists. That keeps a known limitation from silently disappearing or being hidden by a threshold change. It also asserts that non-duplication checks produce no noise and that every duplicate finding has `confidence: 'potential'` with a suggestion pointing to the other file and line.

## Results on 0.4.0

| Measure                | Result | Calculation                                               |
| ---------------------- | -----: | --------------------------------------------------------- |
| True positives         |  6 / 7 | 7 intended duplicates minus 1 miss                        |
| False negatives        |      1 | `Same route via helper alias`                             |
| True negatives         |  6 / 7 | 7 intended non-duplicates minus 1 false alarm             |
| False positives        |      1 | `Independent shipping and tax teams with identical rules` |
| Precision              | 85.7 % | 6 / (6 + 1)                                               |
| Recall                 | 85.7 % | 6 / (6 + 1)                                               |
| Specificity            | 85.7 % | 6 / (6 + 1)                                               |
| Accuracy               | 85.7 % | 12 / 14                                                   |
| Non-duplicate findings |      0 | Asserted for every pair                                   |

## How to read this

- **Small and synthetic.** Fourteen minimal pairs cannot represent real codebases, monorepos, generated code, framework conventions or intentional parallel implementations. No confidence interval is meaningful at this size.
- **Known misses.** The structural comparison keeps direct call names, property names and string values. Renaming a helper alias (`serialize` → `encode`) prevents a structural match. Behaviorally equivalent rewrites with a different shape can also escape.
- **Known false alarms.** Two unrelated teams with byte-for-byte identical rule bodies trigger the structural check because syntax cannot establish ownership or intent. The finding suggests inspecting both implementations before deciding; it is never a policy error.
- **No threshold tuning.** Default thresholds were not adjusted to improve this table. Both the miss and the false alarm remain in the test expectations.
- **Exact and structural checks.** The corpus includes exact printed-body duplicates, identifier-normalized cases and numeric-literal changes. It does not measure every analyzer setting or the Python/Go body rules in isolation.
- **Real-world validation is separate.** Developer precision, recall and interruption rates require voluntary beta feedback as described in [BETA.md](BETA.md). No participant data or retention statistics exist for this release.
