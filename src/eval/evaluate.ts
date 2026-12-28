import type { RetrievedChunk } from "../types.ts";
import type { EvalQuestion } from "./dataset.ts";
import { ndcgAtK, precisionAtK, recallAtK, reciprocalRank } from "./metrics.ts";
import { rankingFor } from "./relevance.ts";

export type Retriever = (question: string, topK: number) => Promise<Array<RetrievedChunk>>;

export interface Scores {
  recall: number;
  precision: number;
  mrr: number;
  ndcg: number;
}

export interface QuestionResult extends Scores {
  id: string;
  question: string;
  firstRelevantRank?: number;
  ms: number;
}

export interface CutoffScores {
  k: number;
  mean: Scores;
}

export interface EvaluateOptions {
  cutoffs?: Array<number>;
  pauseMs?: number;
}

export interface EvalReport {
  label: string;
  topK: number;
  questions: number;
  mean: Scores;
  cutoffs: Array<CutoffScores>;
  meanMs: number;
  results: Array<QuestionResult>;
}

const SCORE_KEYS = ["recall", "precision", "mrr", "ndcg"] as const;

const average = (values: Array<number>): number => {
  if (values.length === 0) return 0;
  const total = values.reduce((sum, value) => sum + value, 0);
  return total / values.length;
};

export const scoreQuestion = (question: EvalQuestion, chunks: Array<RetrievedChunk>, topK: number): Scores => {
  const locations = chunks.map((chunk) => chunk.metadata);
  const ranking = rankingFor(locations, question.relevant);
  const spanCount = question.relevant.length;
  return {
    recall: recallAtK(ranking, spanCount, topK),
    precision: precisionAtK(ranking, topK),
    mrr: reciprocalRank(ranking),
    ndcg: ndcgAtK(ranking, spanCount, topK),
  };
};

export const meanScores = (results: Array<Scores>): Scores => {
  const mean: Scores = { recall: 0, precision: 0, mrr: 0, ndcg: 0 };
  for (const key of SCORE_KEYS) {
    mean[key] = average(results.map((result) => result[key]));
  }
  return mean;
};

export interface RankChanges {
  better: number;
  worse: number;
}

const rankOf = (result: QuestionResult | undefined): number => result?.firstRelevantRank ?? Number.POSITIVE_INFINITY;

// Counts questions instead of averaging them: with few questions it shows whether a gain is broad or two lucky ones.
export const rankChanges = (baseline: Array<QuestionResult>, other: Array<QuestionResult>): RankChanges => {
  const before = new Map(baseline.map((result) => [result.id, result]));
  const changes: RankChanges = { better: 0, worse: 0 };
  for (const result of other) {
    const from = rankOf(before.get(result.id));
    const to = rankOf(result);
    if (to < from) changes.better++;
    if (to > from) changes.worse++;
  }
  return changes;
};

export const evaluate = async (
  label: string,
  dataset: Array<EvalQuestion>,
  retrieve: Retriever,
  topK: number,
  options?: EvaluateOptions,
): Promise<EvalReport> => {
  const results: Array<QuestionResult> = [];
  const retrieved: Array<Array<RetrievedChunk>> = [];
  for (const question of dataset) {
    if (options?.pauseMs && results.length > 0) await Bun.sleep(options.pauseMs);
    const startedAt = performance.now();
    const chunks = await retrieve(question.question, topK);
    const ms = performance.now() - startedAt;
    retrieved.push(chunks);
    const scores = scoreQuestion(question, chunks, topK);
    const firstRelevantRank = scores.mrr > 0 ? Math.round(1 / scores.mrr) : undefined;
    results.push({ id: question.id, question: question.question, ...scores, firstRelevantRank, ms });
  }
  const scoresAt = (k: number): Scores =>
    meanScores(dataset.map((question, index) => scoreQuestion(question, (retrieved[index] ?? []).slice(0, k), k)));
  const cutoffs = (options?.cutoffs ?? [topK]).map((k) => ({ k, mean: scoresAt(k) }));
  return {
    label,
    topK,
    questions: results.length,
    mean: meanScores(results),
    cutoffs,
    meanMs: average(results.map((result) => result.ms)),
    results,
  };
};
