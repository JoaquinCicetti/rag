# Step 1: Minimum Viable RAG

Objective: A complete, hand-crafted pipeline that ingests documents and answers questions with citations.

## Decisions

**Chunking.** Fixed-size by characters: 1000 chars, overlap 200. Within each window, the cut prefers, in order: paragraph break, line break, end of sentence, space. Cuts are sought only in the second half of the window so chunks do not become too small. The `start`/`end` offsets point to the original text. It is deliberately simple; step 2 compares strategies.

**Stable IDs.** `sourceId = sha256(relative sourcePath)`, `chunkId = uuid(sha256(sourceId + ":" + chunkIndex))`. Qdrant requires a UUID or integer as the point ID, so we format the first 16 bytes of the hash as a UUID. Consequence: re-ingesting the same file overwrites the points instead of duplicating them. Before the upsert, previous chunks for that `sourceId` are deleted to avoid leaving orphans if the document shrank.

**Embeddings.** `bge-m3` via Ollama (`/api/embed`, batches of 16). Multilingual, 1024 dims, cosine similarity. The client validates the dimension against `EMBED_DIM` to fail early if the model changes.

**Vector store.** Qdrant with a single collection `documents`. Payload: `sourceId`, `sourcePath`, `title`, `chunkIndex`, `start`, `end`, `text`. Payload indices on `sourceId` and `sourcePath` for cheap filters.

**Retrieval.** Vector search only, top-k 5 by default. The `vectorSearch` signature already receives filters so step 3 can add BM25, hybrid, and re-ranking without changing the callers.

**Context builder.** Maintains order by score, numbers each chunk `[n]`, adds `source: path#chunkN | title`, and cuts by character budget (`CONTEXT_MAX_CHARS`, ~4 chars per token). Discarded chunks are counted for observability.

**Prompt.** The system prompt requires answering only with the context, citing `[n]` after each statement, answering in the language of the question, and using exactly the phrase "No hay suficiente información en los documentos para responder." when there is not enough information. Temperature 0.

**Citations.** The `[n]` actually used by the model are extracted and only those citations are returned, each with `sourcePath`, `chunkIndex`, `score`, and a snippet. The full retrieved chunks go into `retrieved` to allow inspecting retrieval separately from the answer.

**LLM.** `LLM` interface with `OllamaLLM` (`/api/chat`, no streaming) and `AnthropicLLM` (Messages API with fetch). Selected via `LLM_PROVIDER`. An OpenRouter provider and a per-question choice came later, in [step 9](09-model-choice.md).

## Output of `ask`

```json
{
  "question": "...",
  "answer": "... [1] ... [2]",
  "citations": [{ "n": 1, "sourcePath": "rag-conceptos.md", "title": "...", "chunkIndex": 0, "score": 0.71, "snippet": "..." }],
  "retrieved": [ { "id": "...", "text": "...", "metadata": { ... }, "score": 0.71 } ],
  "model": "llama3.1",
  "timings": { "embedMs": 0, "searchMs": 0, "generateMs": 0, "totalMs": 0 }
}
```

## Known limitations (to be resolved in subsequent steps)

- Only `.md` and `.txt`. No section or page in metadata.
- No lexical search, no re-ranking, no query rewriting.
- Context budget is by characters, not actual tokens.
- No verification that the answer is supported by the context (step 6).
- No evaluation dataset (step 7) nor persisted traces (step 8).
