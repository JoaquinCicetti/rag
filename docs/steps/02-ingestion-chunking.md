# Step 2: ingestion and chunking

Objective: read real formats (Markdown, TXT, PDF, HTML, DOCX), be able to change chunking strategy without touching the rest of the pipeline, and have each chunk know which section and page it came from.

## Decisions

**Everything normalizes to markdown.** Each format has its loader in `src/ingest/loaders.ts` and all return text with headings `#`. This means there is a single section parser (`src/ingest/structure.ts`) for all formats, the same idea already used by `jatsToMarkdown` with Europe PMC papers.

- **HTML**: `src/ingest/html.ts` uses the `HTMLRewriter` brought by Bun, with no dependencies. It converts `h1`–`h6`, paragraphs, lists, `pre` (to a block with ```) and table rows. It discards `script`, `style`, `nav`, `footer`, `aside`, `form` and similar elements. `header` is preserved because many articles place the `h1` there. The title comes from the first `h1` and, if none exists, from `<title>`.
- **DOCX**: `mammoth` converts it to HTML and then it goes through the same converter. This is the only new dependency: parsing the zip and OOXML manually taught nothing about RAG.
- **PDF**: `unpdf` with `mergePages: false`. Pages are joined with a blank line and the offset of each one is saved (`Document.pages`), which allows stating in which page a chunk falls. A PDF does not have headings, so it has no sections.

**A strategy is a function that returns spans.** Each chunker (`src/ingest/chunkers/`) receives the text and returns offsets `{ start, end }`. It never rewrites text, so `chunk.text === doc.text.slice(start, end)` holds for all of them and metadata is calculated in one place (`chunkDocument`). It is chosen via `CHUNK_STRATEGY` or `--strategy`.

| Strategy | How it cuts | Overlap |
| --- | --- | --- |
| `fixed` | Window of `CHUNK_SIZE` chars; the cut prefers paragraph, line, sentence, space (step 1) | `CHUNK_OVERLAP` chars |
| `paragraph` | Groups whole paragraphs until size is filled. A heading never ends up at the end of a chunk: it moves to the next one with its text | Repeats the last paragraphs that fit in `CHUNK_OVERLAP` |
| `heading` | One chunk per section. Headings without body are merged into the following section; sections larger than the size are subdivided by paragraphs | No |
| `semantic` | Embeds each sentence (with a neighbor on each side), measures cosine distance between consecutive sentences and cuts where it exceeds the `CHUNK_SEMANTIC_PERCENTILE` percentile | No |

When a unit does not fit in `CHUNK_SIZE` (a huge paragraph or sentence), all fall back to `fixed` for that part. `semantic` also merges groups smaller than a quarter of the size and splits those that cross the boundary with the highest distance.

### Try it

<ChunkingPlayground>

Colours alternate between consecutive chunks. The stronger tone marks text that falls in two chunks (overlap). This runs the real code in `src/ingest/chunkers/`. `semantic` is missing because it needs the embedding model.

</ChunkingPlayground>

**`fixed` remains the default.** The numbers below say which cuts more cleanly, not which retrieves better. That is decided in step 7 with a question dataset.

**Metadata per chunk.** `sourceId`, `sourcePath`, `title`, `chunkIndex`, `start`, `end`, `strategy`, `format`, `contentHash`, and when they exist `section`, `page` and `pageEnd`. The section is the breadcrumb of headings (`Retrieval > Top-k`) without repeating the document title. If a chunk touches more than one section, it keeps the one that occupies the most characters. The context builder adds `section` and `page` to the header of each block, and citations return them.

**Stable IDs.** `chunkId = uuid(sha256(sourceId:start:end))`. Previously it was `sourceId:chunkIndex`, which identified "chunk number N" and not a specific piece of the document: if an earlier chunk changed size, the same ID would start pointing to different text. Now the ID is the source range. `chunkIndex` remains only for sorting and display (`file#chunk3`). `Document.contentHash` and the chunk's `contentHash` allow detecting if content has changed without comparing text.

Consequence for step 7: the expected sources of the evaluation dataset must be expressed as `sourcePath` + character range, not as chunk IDs, because each strategy generates different chunks over the same text.

**Re-ingestion is required.** The IDs and payload have changed. `ingest` deletes old chunks from each source before upserting, so it is enough to run it again.

## Comparison

`bun run chunks <path>` loads documents and applies each strategy without indexing anything. With 5 markdown papers (213,502 chars), `CHUNK_SIZE=1000`, `CHUNK_OVERLAP=200`:

| Strategy | Chunks | Min | p50 | Average | Max | Ends mid-sentence | Crosses sections | Time |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `fixed` | 336 | 370 | 859 | 831 | 999 | 25.6% | 32.4% | 3 ms |
| `paragraph` | 308 | 219 | 789 | 744 | 1000 | 2.3% | 7.5% | 2 ms |
| `heading` | 331 | 72 | 727 | 691 | 1000 | 1.2% | 0.0% | 3 ms |
| `semantic` | 344 | 259 | 624 | 619 | 1000 | 9.3% | 12.8% | 30 s |

- `fixed` mixes two sections in a third of the chunks and cuts mid-sentence one out of every four times.
- `paragraph` rarely cuts sentences, but still joins the end of one section with the beginning of another.
- `heading` never crosses sections. The cost is small chunks (sections of one line like "Disclosure").
- `semantic` embedded 183,515 tokens just to find boundaries, almost triple what it costs to index the chunks (65,224). It cuts better than `fixed` but ignores headings, which in these documents already mark topic changes.

"Ends mid-sentence" counts chunks that do not end with `.`, `!`, `?`, `:` or `;`. "Crosses sections" counts those touching the body of more than one section.

## Known limitations

- Pieces of a subdivided section do not repeat the heading in the text, only in metadata.
- HTML and DOCX tables remain as rows `a | b`, without repeated headers.
- Code blocks with blank lines can be split between chunks in `paragraph` and `heading`.
- The sentence separator is a regex: abbreviations like "et al." or "Fig." generate extra cuts, which `semantic` usually re-merges.
- Scanned PDFs (without text layer) result in an empty document and are skipped.
