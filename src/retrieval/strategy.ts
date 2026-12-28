export type FirstStage = "vector" | "bm25" | "hybrid";

export interface SearchStages {
  first: FirstStage;
  rerank: boolean;
}

export const SEARCH_STRATEGIES = ["vector", "bm25", "hybrid", "rerank", "hybrid-rerank"] as const;
export type SearchStrategy = (typeof SEARCH_STRATEGIES)[number];

const STAGES: Record<SearchStrategy, SearchStages> = {
  vector: { first: "vector", rerank: false },
  bm25: { first: "bm25", rerank: false },
  hybrid: { first: "hybrid", rerank: false },
  rerank: { first: "vector", rerank: true },
  "hybrid-rerank": { first: "hybrid", rerank: true },
};

export const stagesOf = (strategy: SearchStrategy): SearchStages => STAGES[strategy];

export const parseSearchStrategy = (value: string): SearchStrategy => {
  const strategy = SEARCH_STRATEGIES.find((candidate) => candidate === value);
  if (!strategy) throw new Error(`search strategy must be one of ${SEARCH_STRATEGIES.join(", ")}, got "${value}"`);
  return strategy;
};
