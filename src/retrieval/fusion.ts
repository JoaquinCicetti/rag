export interface Identified {
  id: string;
}

export interface Fused<T> {
  item: T;
  score: number;
}

// The constant of the original paper. A larger one flattens the difference between the first ranks.
export const RRF_K = 60;

// Cosine and BM25 scores are on different scales, so reciprocal rank fusion adds up positions instead of scores.
export const reciprocalRankFusion = <T extends Identified>(rankings: Array<Array<T>>, k = RRF_K): Array<Fused<T>> => {
  const fused = new Map<string, Fused<T>>();
  for (const ranking of rankings) {
    for (const [index, item] of ranking.entries()) {
      const gained = 1 / (k + index + 1);
      const known = fused.get(item.id);
      if (known) known.score += gained;
      else fused.set(item.id, { item, score: gained });
    }
  }
  return [...fused.values()].sort((left, right) => right.score - left.score);
};
