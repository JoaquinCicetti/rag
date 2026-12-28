# Architecture

Current state: step 2 (ingestion and chunking). This document is updated as each roadmap step lands.

## Pipeline

```
INGEST   file/dir ──► loaders (md, txt, pdf, html, docx ──► markdown) ──► chunk (fixed | paragraph | heading | semantic) ──► embed (Ollama bge-m3) ──► Qdrant upsert
                                          │ stable ids: uuid(sha256(sourceId:start:end))
ASK      question ──► search (vector | bm25 | hybrid) ──► re-rank (optional) ──► context builder ([n] + source) ──► LLM (Ollama qwen3.5:35b) ──► answer + citations
```

## Module map

| Path | Responsibility |
| --- | --- |
| `src/config.ts` | env parsing with defaults |
| `src/types.ts` | `Document`, `Chunk`, `RetrievedChunk`, `Citation`, `Answer` |
| `src/ingest/loaders.ts` | file discovery, one loader per format (`.md`, `.txt`, `.pdf`, `.html`, `.docx`), title extraction, PDF page offsets |
| `src/ingest/html.ts` | HTML to markdown with Bun's `HTMLRewriter` (also used for DOCX via `mammoth`) |
| `src/ingest/structure.ts` | heading sections and page lookup over the normalised text |
| `src/ingest/chunk.ts` | strategy dispatch + chunk metadata (section, page, hashes) |
| `src/ingest/chunkers/*` | `fixed`, `paragraph`, `heading` and `semantic` span strategies |
| `src/ingest/ids.ts` | deterministic source and chunk ids |
| `src/embeddings/ollama.ts` | `Embedder` interface + Ollama implementation |
| `src/vectorstore/qdrant.ts` | `VectorStore` interface + Qdrant implementation |
| `src/retrieval/retrieve.ts` | runs the chosen search strategy: first stage, then optional re-ranking; keeps the first order if the re-ranker fails |
| `src/retrieval/strategy.ts` | the strategies (`vector`, `bm25`, `hybrid`, `rerank`, `hybrid-rerank`) and the stages of each |
| `src/retrieval/search.ts` | vector search |
| `src/retrieval/bm25.ts` | tokenizer, inverted index and BM25 scoring, also run by the docs in the browser |
| `src/retrieval/lexical.ts` | BM25 over the chunks stored in Qdrant, kept in memory for a minute |
| `src/retrieval/fusion.ts` | reciprocal rank fusion |
| `src/retrieval/rerank.ts` | reorders the candidates by the re-ranker's scores and traces it |
| `src/retrieval/reranker.ts` | `Reranker` interface + HTTP client for OpenRouter and `llama.cpp` |
| `src/retrieval/deps.ts` | creates what the chosen strategies need |
| `src/retrieval/documents.ts` | rebuilds a document's text from its chunks, keeping offsets exact |
| `src/generation/context.ts` | numbered context block with a char budget |
| `src/generation/prompt.ts` | system prompt, "no info" sentence |
| `src/generation/llm.ts` | `LLM` interface, Ollama and Anthropic implementations |
| `src/generation/openrouter.ts` | OpenRouter implementation (OpenAI format) and, in `openrouterCatalog.ts`, its free models |
| `src/generation/models.ts` | `provider:model` ids and one `LLM` per id |
| `src/settings/modelSettings.ts` | The models offered to visitors and the default, kept in `SETTINGS_FILE` |
| `src/ui/markdown.ts` | Parses an answer's markdown into a tree the page renders with DOM nodes, never HTML strings; served transpiled as `/markdown.js` |
| `src/pipeline/ingest.ts` | ingest orchestration, idempotent |
| `src/pipeline/ask.ts` | ask orchestration, citation extraction |
| `src/cli/*` | `setup`, `ingest`, `chunks`, `ask`, `traces`, `papers` commands |
| `src/papers/*` | paper agent, open-access sources, JATS and MathML to markdown |
| `src/api/server.ts` | Hono: `GET /`, `GET /admin`, `GET /health`, `GET /models`, `GET /markdown.js`, `POST /search`, `POST /ask`, `GET /documents`, `GET /documents/:sourceId`, and behind the admin password `POST /ingest`, `GET /traces` |
| `src/api/admin.ts` | `GET` and `POST /admin/links`, `POST /admin/uploads`, `GET` and `PUT /admin/models` |
| `src/api/session.ts` | admin sign-in: `POST /admin/login`, `POST /admin/logout`, `GET /admin/session`, and the guard that accepts the session cookie or a bearer token |
| `src/api/twoFactor.ts` | the optional code from an authenticator app (RFC 6238), off without `ADMIN_TOTP_SECRET` |
| `src/ingest/remote.ts` | fetches a public link, refuses private addresses, picks the parser by content type |
| `src/ingest/linkQueue.ts` | in-memory queue that ingests links one at a time |
| `src/ui/index.html` | search and document viewer, one file with no build step |

## Design rules

- Every external call is plain `fetch` or a thin client. No orchestration framework until the roadmap says so.
- Interfaces (`Embedder`, `VectorStore`, `Reranker`, `LLM`) exist so implementations can be swapped and later compared in the evaluation step.
- Every chunk is traceable: `sourcePath`, `chunkIndex`, character offsets `start`/`end` in the normalised text, plus `section` and `page` when the format has them.
- Ingestion is idempotent by construction (ids derived from content location, stale chunks per source removed once the new vectors exist, right before upsert).

## Data stores

| Store | Used from | Contents |
| --- | --- | --- |
| Qdrant | step 1 | chunk vectors + payload (text + metadata) |
| Postgres | step 9 | documents, versions, tenants, traces |
| MinIO | step 9 | original uploaded files |
