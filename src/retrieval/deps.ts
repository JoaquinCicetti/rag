import { createEmbedder } from "../embeddings/embedder.ts";
import { createVectorStore } from "../vectorstore/qdrant.ts";
import { LexicalIndex } from "./lexical.ts";
import { createReranker } from "./reranker.ts";
import type { RetrieveDeps } from "./retrieve.ts";
import { stagesOf, type SearchStrategy } from "./strategy.ts";

// The re-ranker needs a key, so it is only created when one of the strategies uses it.
export const createRetrieveDeps = (strategies: Array<SearchStrategy>): RetrieveDeps => {
  const store = createVectorStore();
  const needsReranker = strategies.some((strategy) => stagesOf(strategy).rerank);
  return {
    embedder: createEmbedder(),
    store,
    lexical: new LexicalIndex(store),
    ...(needsReranker ? { reranker: createReranker() } : {}),
  };
};
