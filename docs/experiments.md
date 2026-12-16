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
| BM25 only | Worse than vector for paraphrased questions, better for those naming symbols or authors |
| Hybrid (vector + BM25, RRF) | Increases recall@1 because each method retrieves what the other misses |
| Re-ranking of top 20 | Increases recall@1 and mrr without touching recall@10 |
| Embeddings `nemotron-3.5-embed-1b:free` on OpenRouter (2048) | Close to `bge-m3` (within 2.6 points of recall@5); if not, try the 8B |
| Chunking `paragraph` and `heading` | Fewer cuts mid-sentence improve the order |
