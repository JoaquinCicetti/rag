# Setup

## Prerequisites

- [Bun](https://bun.sh) 1.2+
- Docker with Compose v2+
- [Ollama](https://ollama.com) installed natively (recommended on macOS for GPU access). If you don't have it, see "Ollama in Docker" below.
- `curl`

## First run

```bash
git clone git@github.com:JoaquinCicetti/rag.git
cd rag
bun run bootstrap
```

`bootstrap` is idempotent. It:

1. Checks `bun`, `docker` and `curl` are installed.
2. Creates `.env` from `.env.example` if missing.
3. Runs `bun install`.
4. Starts Qdrant, Postgres and MinIO with `docker compose up -d` and waits until they are healthy.
5. Verifies Ollama is reachable and pulls `bge-m3` and `qwen3.5:35b` if absent (about 23 GB total the first time).
6. Creates the Qdrant collection with the right vector dimension.

Then:

```bash
bun run ingest data/samples          # index the sample docs
bun run ask "¿Qué es un chunk?"      # ask, get an answer with [n] citations
bun run dev                          # HTTP API on :3000
```

## Services

| Service | URL | Notes |
| --- | --- | --- |
| Qdrant REST | http://127.0.0.1:6333 | dashboard at http://127.0.0.1:6333/dashboard |
| Qdrant gRPC | 127.0.0.1:6334 | |
| Postgres | 127.0.0.1:5432 | user/pass/db `rag` (from `.env`) |
| MinIO API | http://127.0.0.1:9000 | bucket `documents` created automatically |
| MinIO console | http://127.0.0.1:9001 | `minioadmin` / `minioadmin` |
| Ollama | http://127.0.0.1:11434 | native, or docker profile |
| RAG API and search UI | http://127.0.0.1:3000 | `bun run dev`. Local only unless `API_HOST` is set. Ingesting and traces need `ADMIN_PASSWORD` |

## Everyday commands

| Command | What it does |
| --- | --- |
| `bun run infra:up` / `infra:down` | start / stop containers, keep data |
| `bun run infra:reset` | **destroys all volumes, deletes downloaded papers** (`*.md` and `*.pdf` directly in `PAPERS_DIR`) and re-bootstraps. Traces and `data/uploads` are kept |
| `bun run infra:ps` / `infra:logs` | status / tail logs |
| `bun run models:pull` | pull the embedding + LLM models |
| `bun run ingest <path> [--strategy heading]` | index a file or directory (`.md`, `.txt`, `.pdf`, `.html`, `.docx`) |
| `bun run chunks <path> [--strategy fixed,paragraph,heading,semantic] [--show N]` | compare chunking strategies without indexing |
| `bun run ask "..." [--top-k 5] [--strategy hybrid] [--json] [--show-context]` | query the index |
| `bun run test` / `typecheck` | unit tests / `tsc --noEmit` |

## Configuration

All settings live in `.env` (see `.env.example` for every key and its default). The ones you are most likely to touch:

- `EMBED_PROVIDER=ollama|openrouter`: where chunks and questions are embedded. See [the embeddings step](./steps/09-embeddings.md).
- `EMBED_MODEL` / `EMBED_DIM`: must match. Changing the model requires a new collection (`QDRANT_COLLECTION`) or `infra:reset`.
- `LLM_PROVIDER=ollama|anthropic|openrouter`, `LLM_MODEL`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`.
- `SETTINGS_FILE`: where `/admin` saves the [models offered to visitors](steps/09-model-choice.md).
- `CHUNK_STRATEGY=fixed|paragraph|heading|semantic`, `CHUNK_SIZE`, `CHUNK_OVERLAP`. `semantic` embeds every sentence at ingest, so it is much slower.
- `TOP_K`, `CONTEXT_MAX_CHARS`.
- `SEARCH_STRATEGY=vector|bm25|hybrid|rerank|hybrid-rerank`: how passages are found and ordered. `SEARCH_CANDIDATES` (20) is how many each search brings before fusing or re-ranking. See [hybrid search](./steps/03-hybrid-search.md) and [re-ranking](./steps/03-reranking.md).
- `RERANK_PROVIDER=openrouter|llamacpp`, `RERANK_MODEL`, `RERANK_TIMEOUT_MS` (8000) and, for `llamacpp`, `RERANK_URL` (`http://127.0.0.1:8081/v1`): only used by the two strategies that re-rank. `openrouter` needs `OPENROUTER_API_KEY`.
- `ADMIN_PASSWORD`: required by `/admin/*`, `/ingest` and `/traces`. Empty (the default) turns them off.
- `ADMIN_TOTP_SECRET`: optional, 32 or more base32 characters. When set, signing in to the admin also needs a code from an authenticator app that holds the same key.
- `ASK_ENABLED=false`: turns off `/ask` and hides the button, for a search-only server.
- `ASK_PER_MINUTE`, `ASK_PER_DAY`: questions per visitor (5 and 50 by default, 0 turns one off). Visitors are told apart by `cf-connecting-ip`, so without Cloudflare in front everyone shares one count.
- `REMOTE_MAX_BYTES`, `REMOTE_TIMEOUT_MS`: limits for [ingesting by link](steps/09-ingest-links.md).

## Ollama in Docker

On a machine without native Ollama:

```bash
USE_DOCKER_OLLAMA=1 bun run bootstrap
# or manually: docker compose --profile ollama up -d
```

The container exposes the same port, so `OLLAMA_URL` does not change. Expect CPU-only inference unless you configure GPU passthrough.

## Troubleshooting

- **`ollama not reachable`**: start the Ollama app, or `ollama serve`, or use the docker profile.
- **`embedding dim mismatch`**: `EMBED_DIM` does not match the model. `bge-m3` is 1024, `nomic-embed-text` is 768.
- **`collection ... has dim X, expected Y`**: you changed the embedding model. Run `bun run infra:reset` or set a new `QDRANT_COLLECTION`.
- **Port already in use**: change the host side of the port mapping in `docker-compose.yml` and the matching URL in `.env`.
- **Slow first answer**: Ollama loads the model into memory on first use. Subsequent calls are faster.
