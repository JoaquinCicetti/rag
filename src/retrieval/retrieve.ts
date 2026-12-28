import { config } from "../config.ts";
import { inSpan } from "../observability/trace.ts";
import type { RetrievedChunk } from "../types.ts";
import { reciprocalRankFusion } from "./fusion.ts";
import type { LexicalSearch } from "./lexical.ts";
import { rerankChunks } from "./rerank.ts";
import type { Reranker } from "./reranker.ts";
import { describeHits, vectorSearch, type SearchDeps, type SearchOptions, type SearchResult } from "./search.ts";
import { stagesOf, type FirstStage, type SearchStrategy } from "./strategy.ts";

export interface RetrieveDeps extends SearchDeps {
  lexical: LexicalSearch;
  reranker?: Reranker;
}

export interface RetrieveOptions extends SearchOptions {
  strategy?: SearchStrategy;
  candidates?: number;
  // For the search box: it answers in milliseconds and has no limit per visitor, so it never calls the re-ranker.
  skipRerank?: boolean;
  // For the evaluation: a run that quietly fell back to the first order would be scored as a re-ranked one.
  failOnRerankError?: boolean;
}

const lexicalSearch = async (query: string, deps: RetrieveDeps, topK: number, options?: RetrieveOptions): Promise<SearchResult> => {
  const startedAt = performance.now();
  const chunks = await inSpan(options?.trace, "lexical", async (span) => {
    const hits = await deps.lexical.search(query, topK, options?.filter);
    span.set({ store: "bm25", topK, returned: hits.length, hits: describeHits(hits) });
    return hits;
  });
  return { chunks, timings: { embedMs: 0, searchMs: performance.now() - startedAt } };
};

const hybridSearch = async (query: string, deps: RetrieveDeps, topK: number, options?: RetrieveOptions): Promise<SearchResult> => {
  // Each method brings more than topK, or a chunk both rank just below the cut would never be fused.
  const depth = Math.max(options?.candidates ?? config.retrieval.candidates, topK);
  const [byVector, byWords] = await Promise.all([
    vectorSearch(query, deps, { ...options, topK: depth }),
    lexicalSearch(query, deps, depth, options),
  ]);
  const chunks = await inSpan(options?.trace, "fuse", (span) => {
    const fused = reciprocalRankFusion([byVector.chunks, byWords.chunks]).slice(0, topK);
    const hits: Array<RetrievedChunk> = fused.map(({ item, score }) => ({ ...item, score }));
    span.set({ store: "rrf", topK, returned: hits.length, hits: describeHits(hits) });
    return hits;
  });
  const { embedMs, searchMs } = byVector.timings;
  return { chunks, timings: { embedMs, searchMs: Math.max(searchMs, byWords.timings.searchMs - embedMs) } };
};

const firstStage = (
  first: FirstStage,
  query: string,
  deps: RetrieveDeps,
  topK: number,
  options?: RetrieveOptions,
): Promise<SearchResult> => {
  if (first === "bm25") return lexicalSearch(query, deps, topK, options);
  if (first === "hybrid") return hybridSearch(query, deps, topK, options);
  return vectorSearch(query, deps, { ...options, topK });
};

export const retrieve = async (query: string, deps: RetrieveDeps, options?: RetrieveOptions): Promise<SearchResult> => {
  const stages = stagesOf(options?.strategy ?? config.retrieval.strategy);
  const topK = options?.topK ?? config.retrieval.topK;
  if (!stages.rerank || options?.skipRerank) return firstStage(stages.first, query, deps, topK, options);

  const { reranker } = deps;
  if (!reranker) throw new Error("this search strategy needs a re-ranker");
  const candidates = Math.max(options?.candidates ?? config.retrieval.candidates, topK);
  const found = await firstStage(stages.first, query, deps, candidates, options);
  if (found.chunks.length < 2) return found;

  const startedAt = performance.now();
  const ordered = await rerankChunks(query, found.chunks, reranker, options?.trace).catch((error: unknown) => {
    if (options?.failOnRerankError) throw error;
    console.error(`re-ranking failed, keeping the ${stages.first} order: ${error instanceof Error ? error.message : String(error)}`);
    return found.chunks;
  });
  return { chunks: ordered.slice(0, topK), timings: { ...found.timings, rerankMs: performance.now() - startedAt } };
};
