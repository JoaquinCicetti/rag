# Step 7 (brought forward): retrieval evaluation

Objective: make "searches better" a number. Without this, every change in step 3 (BM25, hybrid, re-ranking) is judged by eye. That's why this part of step 7 is done before step 3.

## Options

**Where the questions come from.**

| Option | Pros | Cons |
| --- | --- | --- |
| Handwritten | They resemble what a person asks | Slow to produce; with few, the number is noise |
| Synthetic (an LLM reads a passage and asks) | Dozens in minutes, reproducible | They resemble the passage; only one passage is marked |
| Real usage logs | They are the true distribution | They don't exist yet: the system has no users |

Synthetic was chosen to start, with manual review. Handwritten ones will be added later as a second, harder dataset.

**How the correct answer is marked.**

| Option | Pros | Cons |
| --- | --- | --- |
| Chunk ID | Exact comparison, trivial | Changing chunking invalidates the entire dataset |
| Full document | Survives any chunking | Too easy: getting the paper right isn't getting the paragraph right |
| Character range | Survives chunking and requires the passage | Must define how much overlap counts |

Character range was chosen.

**What is evaluated.** Retrieval and generation fail for different reasons. If only the final answer is measured, a poor result doesn't say which of the two parts to fix. We start with retrieval because it's cheap, deterministic, and sets the ceiling: the LLM cannot cite what it didn't receive.

## Decisions

**Only retrieval is measured.** The question goes in, chunks come out ordered, and they are compared against what should have appeared. The LLM is not called, so a run takes seconds and is deterministic. Answer quality (faithfulness) is left for later.

**The expected source is a range, not a chunk.** Each question stores `sourcePath` + `start` + `end`. A retrieved chunk counts as relevant if it covers at least half the range, or if the range covers half the chunk (`src/eval/relevance.ts`). This way the same dataset serves to compare chunking strategies.

**The dataset is synthetic.** `eval:generate` takes random passages (ordered by `sha256(seed:chunkId)`, reproducible), and the LLM writes a question that that passage answers. It's cheap and provides volume. Its biases:

- The question resembles the passage, which favors lexical search. A person asks with different words.
- Only one passage is marked as relevant, even if others also answer. Precision is underestimated.
- Some questions depend on context ("what statistical software was used?") and don't have a single answer in the corpus. These should be reviewed manually and deleted.

**A retriever is a function.** `Retriever = (question, topK) => chunks`. `--strategy` takes several, separated by commas, and prints one row for each. Each new experiment implements that signature and runs against the same dataset.

## Metrics

| Metric | Question answered |
| --- | --- |
| `recall@k` | Is the correct passage among the top k? It's the ceiling of what the LLM can answer |
| `precision@k` | What part of the k is relevant? Measures noise entering the context |
| `mrr` | At what position does the first relevant appear? (1/position, averaged) |
| `ndcg@k` | Like recall, but a hit counts less the lower it is |

### Try it

<RankingPlayground>

Each box is a retrieved chunk, in order. Click one to mark which expected passage it covers (A, B, C). The numbers come from `src/eval/metrics.ts`, the same code `bun run eval` uses.

</RankingPlayground>

Things to try: move the single hit from position 1 to 5 (recall@5 doesn't change, mrr and ndcg do); put two chunks covering the same passage (precision rises, recall doesn't); lower k below the hit position.

## Baseline

16 papers, 883 chunks `fixed` (1000/200), `bge-m3`, cosine distance, 39 questions (`data/eval/papers.jsonl`):

| k | recall | precision | mrr | ndcg |
| --- | --- | --- | --- | --- |
| 1 | 0.744 | 0.744 | 0.744 | 0.744 |
| 5 | 0.923 | 0.215 | 0.821 | 0.847 |
| 10 | 0.949 | 0.113 | 0.823 | 0.854 |

Reading: the correct passage is almost always in the top 5, but one out of four times it's not first. The margin for improvement lies in ordering (re-ranking), not in finding more.

With 39 questions, one question moves recall by 2.6 points. Differences smaller than that are noise.

## Usage

```bash
bun run eval:generate data/papers --count 40 --out data/eval/papers.jsonl
bun run eval data/eval/papers.jsonl --strategy vector --misses
```

The dataset is generated with the same root used in `ingest`, because `sourcePath` is relative to it. One run prints the metrics at k = 1, 5 and 10 (and at `--top-k` when it is larger). Each run is saved in `data/eval/runs/<strategy>.json` (`<label>-<strategy>.json` with `--label`) and annotated in the [log](../experiments.md).
