# Step 3 (partial): re-ranking

Objective: put the right passage first. The [baseline](./07-evaluation.md) finds it in the top 5 for 92% of the questions but puts it first for only 74%, so the margin is in the order, not in finding more.

Vector search compares two summaries that were made apart: one vector for the question, one for the chunk. A re-ranker (cross-encoder) reads the question and the chunk together and scores that pair. It is far more precise and far too slow for the whole index, so it only sees the candidates that a first search brings: vector search, or [hybrid search](./03-hybrid-search.md).

```
question ──► vector or hybrid search (top 20) ──► re-ranker scores each (question, chunk) ──► sort ──► top 5
```

## Options

**Which model.** Production has two ARM cores and no GPU, and the documents are in English and Spanish.

| Option | Pros | Cons |
| --- | --- | --- |
| Local `bge-reranker-v2-m3` | Multilingual, same family as the embeddings, nothing leaves the server | A published test took 8.7 s for 20 short texts on a 4-core laptop CPU, already too slow, and this server has two cores. Ollama has no rerank endpoint, so it needs a second server (`llama.cpp`) |
| A small local cross-encoder (MiniLM type) | Light enough for a CPU | The usual ones are English only; the multilingual ones are older and weaker |
| The chat model, asked to sort the passages | No new model | Spends a chat request per question, slow, and the order can come back malformed |
| OpenRouter, free `nvidia/nemotron-3.5-rerank-8b:free` | $0, a GPU does the work, Spanish among its 34 languages, reads up to 32K tokens per pair | Shares the free quota (20 requests a minute; 50 a day, or 1000 after buying $10 of credits); adds seconds; NVIDIA logs what is sent |
| OpenRouter, paid `nvidia/nemotron-3.5-rerank-8b` | Same model without the free quota, $0.05 per million tokens | Costs money, about $0.0003 for 20 chunks of 1000 characters; the text leaves the server |

Nemotron 3.5 Rerank 8B on OpenRouter: the free version to evaluate it, and the paid one if visitors use up the free quota. `bge-reranker-v2-m3` stays available for a machine with a GPU.

## Decisions

**One setting chooses the search.** `SEARCH_STRATEGY` is `vector` (the default), `bm25`, `hybrid`, `rerank` (over vector) or `hybrid-rerank`. Nothing changes until a run beats the baseline, and `--strategy` tries another one in `ask` and `eval` without touching the configuration.

**One client for both models.** OpenRouter and `llama.cpp` accept the same `POST /rerank` request, so `HttpReranker` covers the remote and the local one. `RERANK_PROVIDER` picks which.

**Twenty candidates** (`SEARCH_CANDIDATES`). The re-ranker can only reorder what it receives, so recall@20 of the first search is its ceiling. More candidates raise the ceiling, the time and the cost.

**If it fails, the question is still answered.** A used-up quota or a timeout (`RERANK_TIMEOUT_MS`, 8 s) leaves the first order and is recorded in the trace. The evaluation does the opposite and stops, because a run that fell back in silence would be the baseline under another name.

**The search box never re-ranks.** It answers in milliseconds and `/search` has no limit per visitor, so re-ranking there would add seconds and let anyone spend the quota. With `hybrid-rerank` it shows the hybrid order.

**`score` stays as the first search gave it.** The new one goes in `rerankScore`: it is a raw model output, can be negative, and only compares chunks of the same question.

## Outcome

**Not measured yet.** This was built on a machine that could not reach Ollama, OpenRouter or the papers. What is checked is the code: the order, the fallback, the trace and the request format, with stand-in services. It has never called the real model.

The commands and the hypotheses are in the [experiment log](../experiments.md#compare-the-search-methods).

## Open

- `SEARCH_CANDIDATES` (10, 20, 50) is another experiment.
- The free model can disappear, as other free ones have. The fallback covers it, and `RERANK_MODEL` changes it.

## Use

```bash
OPENROUTER_API_KEY=sk-or-... bun run ask "What limits mold growth in stored grain?" --strategy rerank --trace
```

`bun run traces <id> --json` shows where each chunk stood before (`previousRank`).

With a local model, on a machine with a GPU:

```bash
llama-server -m bge-reranker-v2-m3-Q8_0.gguf --reranking --port 8081 --batch-size 2048 --ubatch-size 2048
RERANK_PROVIDER=llamacpp RERANK_MODEL=bge-reranker-v2-m3 bun run ask "..." --strategy rerank --trace
```
