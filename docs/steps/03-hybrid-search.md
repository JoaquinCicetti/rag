# Step 3 (partial): BM25 and hybrid search

Objective: find passages by their words as well as by their meaning, and be able to compare both. Vector search handles paraphrases well and is weak with exact names: an author, a model, a symbol. Those are the questions BM25 answers best.

```
            ┌─► vector search ──┐
question ───┤                   ├─► reciprocal rank fusion ──► top 5
            └─► BM25 ───────────┘
```

## Options

**Where BM25 runs.**

| Option | Pros | Cons |
| --- | --- | --- |
| Qdrant sparse vectors | One store, scales, fusion included | Every document has to be ingested again, and the interesting part stays hidden |
| Postgres full-text search | Already in the Compose file | Its ranking is not BM25, and it needs a second copy of the text |
| By hand, in memory | Nothing to ingest again, every line can be read | Loads all the text; fine for hundreds or thousands of chunks, not for millions |

By hand. The roadmap asks for it, and the experiment needs the same index as the baseline.

**How two rankings become one.**

| Option | Pros | Cons |
| --- | --- | --- |
| Weighted sum of scores | Keeps how much better each result is | Cosine goes from 0 to 1 and BM25 has no maximum, so they need normalising and a weight to tune |
| Reciprocal rank fusion (RRF) | Only uses positions, nothing to tune | Forgets by how much one result beat another |

RRF.

## Decisions

**BM25.** For each word of the question, a chunk scores more if it repeats the word (with less and less gain, `k1 = 1.2`), if the word is rare in the index, and if the chunk is short (`b = 0.75`). The code is `src/retrieval/bm25.ts`.

**Words are compared without case, accents or subscripts.** "húmedo" matches "humedo" and "CO₂" matches "CO2". There is no stemming, so "grain" does not match "grains", and there is no stop word list: common words weigh little, but not zero.

**RRF.** Each chunk adds `1 / (60 + position)` for every ranking it appears in. A chunk both methods place well beats one that only leads a single list.

**Each method brings 20 candidates** (`SEARCH_CANDIDATES`) before fusing. If each brought only the final 5, a chunk that both rank sixth would be lost.

**The index in memory is rebuilt every minute** at most, when a question arrives. The CLI ingests from another process, so the server can't know when the documents change.

**`score` depends on the method.** Cosine for vector, BM25's own for `bm25`, and the RRF sum for `hybrid` (always small, about 0.03). They can't be compared with each other.

### Try it

<HybridPlayground>

Each letter is a passage, best first. BM25 and the fusion run the project's code. The vector order is written by hand, because the browser has no embedding model.

</HybridPlayground>

Things to try:

- **"What did Mylona use to measure CO2?"** The name and the symbol put C first in BM25, and the fusion lifts it to the top. Lower k and the first position of each list weighs more: B goes ahead of E.
- **"How does spoilage begin in wet cereal?"** It shares no useful word with B, the right passage. BM25 only matches "in", so here the vector order does the work.
- **"What is the GAB model for?"** The right one is E. Each method puts A and E first and second in opposite order, so they tie and the vector order decides. A [re-ranker](./03-reranking.md) exists for ties like this one.

## Outcome

**Not measured yet**, for the reason given in [re-ranking](./03-reranking.md#outcome). The commands and the hypotheses are in the [experiment log](../experiments.md#compare-the-search-methods).

One bias to keep in mind: the questions of the dataset were written by an LLM that was reading the passage, so they share more words with it than a person's question would. That favours BM25 and hybrid.

## Open

- Stemming in English and Spanish.
- Hybrid search in Qdrant, if the index outgrows memory.

## Use

```bash
bun run ask "What did Mylona measure?" --strategy hybrid --trace
SEARCH_STRATEGY=hybrid bun run dev     # the search box and /ask both use it
```
