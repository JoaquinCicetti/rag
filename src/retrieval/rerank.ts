import { inSpan, type Trace } from "../observability/trace.ts";
import type { RetrievedChunk } from "../types.ts";
import type { Reranker } from "./reranker.ts";

const orderByScore = (chunks: Array<RetrievedChunk>, scores: Array<number>): Array<RetrievedChunk> => {
  const scored = chunks.map((chunk, index) => {
    const rerankScore = scores[index];
    if (rerankScore === undefined) throw new Error(`no rerank score for chunk ${chunk.id}`);
    return { ...chunk, rerankScore };
  });
  return scored.sort((left, right) => right.rerankScore - left.rerankScore);
};

export const rerankChunks = (
  query: string,
  chunks: Array<RetrievedChunk>,
  reranker: Reranker,
  trace?: Trace,
): Promise<Array<RetrievedChunk>> =>
  inSpan(trace, "rerank", async (span) => {
    span.set({ model: reranker.model, candidates: chunks.length });
    const texts = chunks.map((chunk) => chunk.text);
    const result = await reranker.rerank(query, texts);
    const ordered = orderByScore(chunks, result.scores);
    const previousRanks = new Map(chunks.map((chunk, index) => [chunk.id, index + 1]));
    span.set({
      totalTokens: result.totalTokens,
      costUsd: result.costUsd,
      hits: ordered.map((chunk) => ({ id: chunk.id, score: chunk.rerankScore, previousRank: previousRanks.get(chunk.id) })),
    });
    return ordered;
  });
