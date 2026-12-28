import type { Embedder } from "../src/embeddings/embedder.ts";
import type { LexicalSearch } from "../src/retrieval/lexical.ts";
import type { Reranker } from "../src/retrieval/reranker.ts";
import type { RetrievedChunk } from "../src/types.ts";
import type { VectorStore } from "../src/vectorstore/qdrant.ts";

const VECTOR = [1, 0, 0];

export const chunk = (id: string, score: number): RetrievedChunk => ({
  id,
  text: `text ${id}`,
  score,
  metadata: {
    sourceId: "paper",
    sourcePath: "paper.md",
    title: "Paper",
    chunkIndex: 0,
    start: 0,
    end: 6,
    strategy: "fixed",
    format: "md",
    contentHash: "hash",
  },
});

export const embedder: Embedder = {
  model: "bge-m3",
  dim: VECTOR.length,
  embed: async (texts) => texts.map(() => VECTOR),
  embedOne: async () => VECTOR,
  embedWithStats: async (texts) => ({
    embeddings: texts.map(() => VECTOR),
    stats: { batches: 1, inputTokens: 4, loadMs: 0, totalMs: 1 },
  }),
};

// Answers like Qdrant: the stored chunks are already in vector order and topK cuts them.
export const storeOf = (chunks: Array<RetrievedChunk>): VectorStore => ({
  ensureCollection: async () => {},
  upsert: async () => {},
  search: async (_vector, topK) => chunks.slice(0, topK),
  count: async () => chunks.length,
  deleteBySource: async () => {},
  clear: async () => {},
  listDocuments: async () => [],
  chunksForSource: async () => [],
  allChunks: async () => chunks,
});

export const lexicalOf = (chunks: Array<RetrievedChunk>): LexicalSearch => ({
  search: async (_query, topK) => chunks.slice(0, topK),
});

export const rerankerScoring = (scoreByText: Map<string, number>): Reranker => ({
  model: "test-reranker",
  rerank: async (_query, texts) => ({ scores: texts.map((text) => scoreByText.get(text) ?? 0), totalTokens: 120, costUsd: 0 }),
});

export const failingReranker: Reranker = {
  model: "test-reranker",
  rerank: async () => {
    throw new Error("rerank failed (429): quota used up");
  },
};
