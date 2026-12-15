export type CoveredSpans = Array<number>;

export type Ranking = Array<CoveredSpans>;

const discountAt = (rank: number): number => 1 / Math.log2(rank + 2);

const isRelevant = (covered: CoveredSpans): boolean => covered.length > 0;

export const recallAtK = (ranking: Ranking, spanCount: number, k: number): number => {
  if (spanCount === 0) return 0;
  const found = new Set(ranking.slice(0, k).flat());
  return found.size / spanCount;
};

export const precisionAtK = (ranking: Ranking, k: number): number => {
  if (k === 0) return 0;
  const relevant = ranking.slice(0, k).filter(isRelevant);
  return relevant.length / k;
};

export const reciprocalRank = (ranking: Ranking): number => {
  const firstRelevant = ranking.findIndex(isRelevant);
  return firstRelevant === -1 ? 0 : 1 / (firstRelevant + 1);
};

export const ndcgAtK = (ranking: Ranking, spanCount: number, k: number): number => {
  const idealHits = Math.min(spanCount, k);
  if (idealHits === 0) return 0;

  const seen = new Set<number>();
  let gained = 0;
  for (const [rank, covered] of ranking.slice(0, k).entries()) {
    const fresh = covered.filter((span) => !seen.has(span));
    if (fresh.length > 0) gained += discountAt(rank);
    for (const span of fresh) seen.add(span);
  }

  let ideal = 0;
  for (let rank = 0; rank < idealHits; rank++) ideal += discountAt(rank);
  return gained / ideal;
};
