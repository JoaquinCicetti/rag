# Step 9 (partial): embed on OpenRouter

Objective: make ingest fast on the server. The ai VM has two ARM cores and no GPU, so Ollama embeds every chunk on the CPU and adding one paper or link takes minutes. Questions are embedded too, but one short text at a time, so ingest is where the wait is.

## Options

| Option | Pros | Cons |
| --- | --- | --- |
| Keep Ollama, tune it (keep the model loaded, bigger batches, more cores) | Nothing leaves the server, no quota | Still CPU-bound; more cores are not free on this host |
| OpenRouter, paid `baai/bge-m3` | Same model as local, so dev and prod match; about $0.01 per million tokens | Costs money, even if very little; the text leaves the server |
| OpenRouter, free `nvidia/nemotron-3.5-embed-1b:free` | $0, a GPU does the work | Free requests share one quota (about 50 a day without credits, 1000 with $10) with visitors' questions; free models come and go; the text leaves the server |

OpenRouter's free NVIDIA embedder. The 8B version (`nvidia/nemotron-3.5-embed-8b:free`) is the fallback if the evaluation shows the 1B retrieves worse.

## Decisions

**A provider per role.** `EMBED_PROVIDER` (`ollama` or `openrouter`) is separate from `LLM_PROVIDER`: a small local chat model can sit next to remote embeddings, or the other way round. Ollama stays the default, so nothing changes locally until it is set. `createEmbedder()` in `src/embeddings/embedder.ts` picks the class.

**Few, large requests.** The free quota counts requests, not tokens, so `EMBED_BATCH_SIZE=64` in production: the 883 chunks of the papers dataset take 14 requests. A 429 is retried once after `retry-after` (at most a minute), then the ingest fails with OpenRouter's message.

**Questions and documents are embedded differently.** Nemotron is asymmetric: it expects to be told whether a text is a question or a passage, and mixing them up costs a lot of accuracy. Every embedding call says which one it is (`EmbedKind`); the OpenRouter embedder sends it as `input_type` (`EMBED_QUERY_TYPE`, `EMBED_DOCUMENT_TYPE`). Ollama ignores it, because `bge-m3` is symmetric.

**The size is asked for.** The request sends `dimensions: EMBED_DIM`. Nemotron's native size is 2048 and it can return any smaller one; production keeps 2048. A reply of another size still fails with `embedding dim mismatch`.

**A new model needs a new index.** Vectors from different models can't be compared, so production writes to a new collection (`QDRANT_COLLECTION=documents-nemotron`) and the documents are added again.

## Open

- Not evaluated yet: run `bun run eval` with the new embedder against the `bge-m3` baseline in the [experiment log](../experiments.md).
- The `input_type` names OpenRouter forwards to NVIDIA (`search_query` / `search_document`) come from its API reference and are not checked against a live reply yet. If they are wrong, set the two env vars.
- Ingest and visitors' questions share the free quota.

## Use

```bash
EMBED_PROVIDER=openrouter \
EMBED_MODEL=nvidia/nemotron-3.5-embed-1b:free \
EMBED_DIM=2048 EMBED_BATCH_SIZE=64 \
QDRANT_COLLECTION=documents-nemotron \
OPENROUTER_API_KEY=sk-or-... bun run ingest data/papers
```
