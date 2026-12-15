# Step 2 (partial): open access papers agent

Objective: gather scientific papers on a topic and feed the ingestion pipeline with real PDFs.

## Decisions

**Legal sources only.** Search in OpenAlex (`is_oa:true`). Each hit is marked `fulltext: yes|uncertain` with a single batch query to Europe PMC, and retrievable ones are prioritized. To fall back, try in order:
1. The full text from Europe PMC (`fullTextXML`, JATS converted to markdown). This is the most reliable source and yields better text than extracting it from a PDF.
2. PDFs from all `locations` in OpenAlex, arXiv, and Unpaywall (requires `CONTACT_EMAIL`).

Wiley, MDPI, Elsevier, and Europe PMC's `pdf=render` return 403 to scripts. We do not attempt to bypass this. Any response that does not start with `%PDF` is discarded.

**Agent with tool calling.** `LLM.chat` accepts `tools` and returns `toolCalls`, mapped to Ollama's `/api/chat` and Anthropic's `tool_use`/`tool_result`. Two tools: `search_papers(query)` and `download_paper(doi)`. The loop stops upon reaching `--max` papers or `PAPERS_MAX_STEPS`.

**Guards for small models.** `llama3.1` 8B tends to narrate downloads without calling the tool and repeats the same search. Therefore:
- if it responds with text without reaching the goal, remind it of how many papers it actually has;
- repeated searches are rejected and only new hits are returned;
- deduplication is performed by DOI and by title (preprint and published version).

**Model.** With `llama3.1` 8B, a run of 5 papers on "Imidazoles" downloaded 2/5 (one off-topic) in 277 s. With `qwen3.5:35b` (mixture-of-experts, with tool support), it downloaded 5/5 relevant ones in 5 steps and 73 s, so it became the default. The guards remain for small models.

**Thinking.** `qwen3.5` thinks by default. `ask` sends `think: false`: with the context already retrieved, this is unnecessary, and the response dropped from 96 s (3,932 tokens) to 16 s (165 tokens). The agent leaves it enabled.

**Tables and equations.** `jatsToMarkdown` keeps tables (`a | b` rows) and formulas (TeX or MathML), and leaves a marker when one exists only as an image. Without this, a paper on isotherms lost exactly its equations and coefficients. PDFs are still plain text, so tables and equations there can come out scrambled.

**Publisher PDFs.** Outside biomedicine almost no paper is in PMC. So results are marked `yes` (PMC or arXiv), `pdf` (there is a link, but the publisher may block it) or `uncertain`, and the agent tries `pdf` instead of discarding them.

**PDF loader.** `unpdf` extracts text with pages merged. The title comes from the filename (`<year>-<title-slug>.pdf`). Page metadata was added later; see [ingestion and chunking](02-ingestion-chunking.md).

**Observability.** Each run is a `papers` trace: one `llm` span per step (tokens and tools requested) and one `tool` span per call (arguments and result).

## Requirements

Bun >= 1.4. Bun 1.2.4 has a segfault with some PDFs inside pdf.js.
