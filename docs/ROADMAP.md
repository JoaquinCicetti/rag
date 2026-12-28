# Development Plan: Production RAG for LLMs

Practical roadmap to move from a RAG implemented from scratch to a robust, evaluable, and production-ready system.

Status: `[x]` done · `[~]` in progress · `[ ]` pending. Each step has its design notes in `docs/steps/`.

## 1. Minimum Viable RAG — `[x]` ([notes](steps/01-mvp.md))

- [x] Implement document ingestion.
- [x] Implement basic chunking.
- [x] Generate embeddings.
- [x] Save embeddings and metadata to a vector database.
- [x] Implement similarity search.
- [x] Build context from retrieved chunks.
- [x] Send context + question to the LLM.
- [x] Return answer with sources/citations.

Technologies: Bun + TypeScript + Docker + Qdrant + Ollama. Do not use LangChain/LlamaIndex yet: implement the pipeline manually to understand each piece.

## 2. Serious Ingestion and Chunking — `[x]` ([notes](steps/02-ingestion-chunking.md), [paper agent](steps/02-paper-agent.md))

- [x] Support Markdown, TXT, PDF, HTML, and DOCX.
- [x] Compare fixed-size chunking.
- [x] Compare paragraph-based chunking.
- [x] Compare heading/section-based chunking.
- [x] Experiment with semantic chunks.
- [x] Add overlap where appropriate.
- [x] Save metadata: document, section, page, title, position, and source ID.
- [x] Design stable IDs to trace each chunk back to its original source.

The comparison in this step is structural (sizes and boundaries, `bun run chunks`). Which one retrieves better is measured in step 7.

## 3. Advanced Retrieval — `[~]` ([hybrid search](steps/03-hybrid-search.md), [re-ranking](steps/03-reranking.md))

- [ ] Implement vector search.
- [~] Implement lexical/keyword search (e.g., BM25). (built, not measured yet)
- [~] Combine vector + keyword in hybrid search. (built, not measured yet)
- [ ] Experiment with different top-k values.
- [ ] Add metadata filters.
- [~] Add re-ranking of results. (built, not measured yet)
- [ ] Measure retrieval quality separately from answer quality.

## 4. Query Understanding — `[ ]`

- [ ] Implement query rewriting.
- [ ] Resolve references to previous conversation turns.
- [ ] Experiment with multi-query retrieval.
- [ ] Split complex questions into sub-questions when necessary.
- [ ] Compare original query vs. transformed query and measure which retrieves better.

## 5. Context Engineering — `[ ]`

- [ ] Create a dedicated Context Builder.
- [ ] Experiment with chunk quantity and size.
- [ ] Remove redundant context.
- [ ] Order chunks by relevance or structure.
- [ ] Include useful metadata in the context.
- [ ] Control token limits.
- [ ] Design instructions for the LLM to answer only with retrieved evidence.
- [ ] Define explicit behavior for "not enough information".

## 6. Grounded Answers and Citations — `[ ]`

- [ ] Each chunk must have an identifiable reference.
- [ ] Return source, document, section, and/or page.
- [ ] Allow the user to navigate from a claim to its source.
- [ ] Detect answers not supported by the context.
- [ ] Prevent the system from inventing information when retrieval is insufficient.

## 7. Evaluation — `[~]` (retrieval advanced, [notes](steps/07-evaluation.md))

- [~] Create a dataset of real questions. (synthetic, needs manual curation)
- [x] Define expected answers and/or expected sources.
- [ ] Measure retrieval quality separately from generation quality.
- [x] Evaluate recall@k and precision@k.
- [ ] Measure faithfulness/groundedness of answers.
- [ ] Compare chunking, embeddings, top-k, and re-ranking strategies.
- [ ] Automate experiments to compare pipeline versions.
- [ ] Create a small benchmark that runs whenever the system changes.

## 8. Observability and Debugging — `[~]` (basic tracing advanced)

- [ ] Trace each request from end to end.
- [ ] Log query rewriting.
- [x] Log embedding model usage.
- [x] Log vector and lexical searches.
- [x] Log retrieval results.
- [x] Log re-ranking.
- [x] Log final context sent to the LLM.
- [~] Log model, tokens, cost, and latency. (tokens, cache, and latency ready; cost pending)
- [x] Measure latency per stage.
- [ ] Build a view to inspect why an answer was generated.

## 9. Production Architecture — `[~]` (ingest by link and model choice brought forward, [links](steps/09-ingest-links.md), [models](steps/09-model-choice.md))

- [ ] Separate ingestion, retrieval, and generation as independent components.
- [ ] Create an ingestion worker/background job.
- [~] Add asynchronous document processing. (in-memory queue for links)
- [ ] Add document and index versioning.
- [ ] Add re-indexing.
- [ ] Add caching where it makes sense.
- [ ] Handle errors, retries, and timeouts.
- [~] Add authentication and data isolation per tenant. (one admin password, no tenants)
- [ ] Prepare for horizontal scalability.

## 10. Agentic RAG — `[ ]`

- [ ] Add tools like `search_documents`, `get_document`, and `get_section`.
- [ ] Allow the model to decide when it needs to search.
- [ ] Allow multiple retrieval steps.
- [ ] Combine RAG with external tools where appropriate.
- [ ] Implement planning for complex questions.
- [ ] Add step limits, timeouts, and controls against loops.

## 11. Final Project — `[ ]`

Build a "Knowledge AI" platform:

- [ ] Document upload.
- [ ] Automatic processing.
- [ ] Indexing.
- [ ] Chat over documents.
- [ ] Hybrid retrieval + re-ranking.
- [ ] Navigable citations.
- [ ] Conversations with memory.
- [ ] Retrieval and traces dashboard.
- [ ] Evaluation dataset + automated benchmark.
- [ ] Index versioning.
- [ ] Multi-tenant support.
- [ ] Public API.
- [ ] Deploy with Docker and a cloud architecture.

## Stack

| Layer | Choice | Status |
| --- | --- | --- |
| Backend | Bun + TypeScript | in use |
| API | Hono | in use |
| Vector DB | Qdrant (Docker) | in use |
| Local LLM | Ollama (`qwen3.5:35b`) | in use |
| Embeddings | Ollama (`bge-m3`, multilingual, 1024 dims) | in use |
| File Storage | MinIO (S3-compatible, Docker) | up, unused until step 9 |
| Database | PostgreSQL (Docker) | up, unused until step 9 |
| Infra | Docker Compose | in use |

## Learning Rule

First, implement each component manually. Only then introduce frameworks like LangChain, LlamaIndex, or others and compare what problems they solve and what abstractions they add.
