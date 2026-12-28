# Experiment Log

Each row is a run of `bun run eval` on the same dataset. Everything is recorded, including what didn't improve: knowing what doesn't work prevents repeating it.

## Rules

- **One change per experiment.** If two things are changed at once, you don't know which one moved the number.
- **Same dataset, same index.** If the data is re-ingested or the dataset is changed, the baseline must be run again.
- **Noise has a size.** With 39 questions, a single question moves recall by 2.6 points. A difference smaller than that is not a result.
- **The hypothesis is written before running.** If it is written after, it always turns out to be correct.

## Dataset `papers.jsonl`

16 papers on grain storage, 883 `fixed` chunks (1000/200), 39 synthetic questions. Details in [retrieval evaluation](steps/07-evaluation.md).

| # | Experiment | Hypothesis | recall@1 | recall@5 | recall@10 | mrr | ndcg@10 | ms/query | Conclusion |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Baseline: vector, `bge-m3`, cosine | | 0.744 | 0.923 | 0.949 | 0.823 | 0.854 | 52 | Finds almost everything. The margin is in the order |

## Next Steps

| Experiment | Hypothesis |
| --- | --- |
| BM25 only (`bm25`) | Worse than vector for paraphrased questions, better for those naming symbols or authors |
| Hybrid, vector + BM25 with RRF (`hybrid`) | Increases recall@1 because each method retrieves what the other misses |
| Re-ranking of top 20 (`rerank`, with `nemotron-3.5-rerank-8b`) | Increases recall@1 and mrr without touching recall@10 |
| Hybrid + re-ranking (`hybrid-rerank`) | Only beats `rerank` if BM25 brings passages that vector search leaves out of its top 20 |
| Embeddings `nemotron-3.5-embed-1b:free` on OpenRouter (2048) | Close to `bge-m3` (within 2.6 points of recall@5); if not, try the 8B |
| Chunking `paragraph` and `heading` | Fewer cuts mid-sentence improve the order |

## Compare the search methods

The first four rows above are built ([hybrid search](steps/03-hybrid-search.md), [re-ranking](steps/03-reranking.md)) and not run yet. They need the papers indexed and `bge-m3` in Ollama, the same as the baseline.

Free and local, seconds each. It also repeats the baseline, and `--top-k 20` adds recall@20, the ceiling of a re-ranker over 20 candidates:

```bash
bun run eval data/eval/papers.jsonl --strategy vector,bm25,hybrid
bun run eval data/eval/papers.jsonl --strategy vector,hybrid --top-k 20 --label ceiling
```

With `OPENROUTER_API_KEY`. Each strategy sends 39 re-ranking requests and the free quota is 50 a day (1000 after buying $10 of credits), so without credits run one a day. The pause keeps it under 20 requests a minute and is not counted in ms/query:

```bash
bun run eval data/eval/papers.jsonl --strategy vector,rerank --pause-ms 3000
bun run eval data/eval/papers.jsonl --strategy vector,hybrid-rerank --pause-ms 3000
```

How to read the table:

- **recall@1** is the number to beat (0.744). One question is worth 2.6 points, so a gain of one question is not a result.
- **better / worse** count the questions whose first relevant chunk moved up or down against the first strategy. Ten better and nine worse is noise, even if the average went up.
- **recall@20 close to recall@10** means the missing passages are not among the candidates, and no re-ranker can bring them up. Hybrid search can.
- **ms/query** is part of the result: a gain that adds seconds may not be worth it for a visitor.
