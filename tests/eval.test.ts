import { describe, expect, test } from "bun:test";
import { parseDataset, serializeDataset, type EvalQuestion } from "../src/eval/dataset.ts";
import { evaluate, meanScores, rankChanges, scoreQuestion, type QuestionResult } from "../src/eval/evaluate.ts";
import { parseGenerated, sampleChunks } from "../src/eval/generate.ts";
import { ndcgAtK, precisionAtK, recallAtK, reciprocalRank } from "../src/eval/metrics.ts";
import { covers, rankingFor } from "../src/eval/relevance.ts";
import type { Chunk, RetrievedChunk } from "../src/types.ts";

const chunkAt = (sourcePath: string, start: number, end: number): RetrievedChunk => ({
  id: `${sourcePath}:${start}:${end}`,
  text: "x".repeat(end - start),
  score: 1,
  metadata: {
    sourceId: sourcePath,
    sourcePath,
    title: sourcePath,
    chunkIndex: 0,
    start,
    end,
    strategy: "fixed",
    format: "md",
    contentHash: "hash",
  },
});

describe("metrics", () => {
  test("recall counts each relevant span once", () => {
    expect(recallAtK([[0], [0], [1]], 2, 2)).toBe(0.5);
    expect(recallAtK([[0], [0], [1]], 2, 3)).toBe(1);
    expect(recallAtK([[], []], 2, 2)).toBe(0);
  });

  test("precision is the share of relevant chunks in the top k", () => {
    expect(precisionAtK([[0], [], [1], []], 4)).toBe(0.5);
    expect(precisionAtK([[0]], 5)).toBe(0.2);
  });

  test("reciprocal rank rewards an early first hit", () => {
    expect(reciprocalRank([[0], []])).toBe(1);
    expect(reciprocalRank([[], [], [0]])).toBeCloseTo(1 / 3);
    expect(reciprocalRank([[], []])).toBe(0);
  });

  test("ndcg is 1 for a perfect ranking and drops when the hit moves down", () => {
    expect(ndcgAtK([[0], [1], []], 2, 3)).toBeCloseTo(1);
    const late = ndcgAtK([[], [], [0]], 1, 3);
    expect(late).toBeCloseTo(0.5);
    expect(ndcgAtK([[0], [0], [0]], 1, 3)).toBeCloseTo(1);
  });
});

describe("relevance", () => {
  const span = { sourcePath: "a.md", start: 1000, end: 2000 };

  test("a chunk covers a span when it holds at least half of the shorter one", () => {
    expect(covers({ sourcePath: "a.md", start: 900, end: 1600 }, span)).toBe(true);
    expect(covers({ sourcePath: "a.md", start: 1200, end: 1400 }, span)).toBe(true);
    expect(covers({ sourcePath: "a.md", start: 200, end: 1100 }, span)).toBe(false);
    expect(covers({ sourcePath: "a.md", start: 3000, end: 4000 }, span)).toBe(false);
    expect(covers({ sourcePath: "b.md", start: 1000, end: 2000 }, span)).toBe(false);
  });

  test("ranking keeps retrieval order", () => {
    const chunks = [chunkAt("b.md", 0, 500), chunkAt("a.md", 1000, 2000)];
    const locations = chunks.map((chunk) => chunk.metadata);
    expect(rankingFor(locations, [span])).toEqual([[], [0]]);
  });
});

describe("evaluate", () => {
  const question: EvalQuestion = {
    id: "q1",
    question: "what?",
    relevant: [{ sourcePath: "a.md", start: 1000, end: 2000 }],
  };

  test("scores a question from retrieved chunks", () => {
    const chunks = [chunkAt("a.md", 0, 900), chunkAt("a.md", 900, 1900)];
    const scores = scoreQuestion(question, chunks, 5);
    expect(scores.recall).toBe(1);
    expect(scores.mrr).toBe(0.5);
    expect(scores.precision).toBe(0.2);
  });

  test("mean averages every score", () => {
    const perfect = { recall: 1, precision: 1, mrr: 1, ndcg: 1 };
    const empty = { recall: 0, precision: 0, mrr: 0, ndcg: 0 };
    expect(meanScores([perfect, empty])).toEqual({ recall: 0.5, precision: 0.5, mrr: 0.5, ndcg: 0.5 });
  });

  test("one run scores every cutoff and asks the retriever once per question", async () => {
    const asked: Array<string> = [];
    const retrieve = async (text: string) => {
      asked.push(text);
      return [chunkAt("a.md", 0, 900), chunkAt("a.md", 900, 1900)];
    };
    const report = await evaluate("rerank-20", [question], retrieve, 2, { cutoffs: [1, 2] });
    expect(asked).toEqual(["what?"]);
    expect(report.cutoffs.map(({ k, mean }) => [k, mean.recall, mean.mrr])).toEqual([
      [1, 0, 0],
      [2, 1, 0.5],
    ]);
  });
});

describe("rankChanges", () => {
  const resultAt = (id: string, firstRelevantRank?: number): QuestionResult => ({
    id,
    question: id,
    recall: 0,
    precision: 0,
    mrr: 0,
    ndcg: 0,
    firstRelevantRank,
    ms: 1,
  });

  test("counts questions that moved up, down, in or out of the ranking", () => {
    const baseline = [resultAt("up", 3), resultAt("down", 1), resultAt("same", 2), resultAt("found"), resultAt("lost", 5), resultAt("never")];
    const other = [resultAt("up", 1), resultAt("down", 2), resultAt("same", 2), resultAt("found", 9), resultAt("lost"), resultAt("never")];
    expect(rankChanges(baseline, other)).toEqual({ better: 2, worse: 2 });
  });
});

describe("dataset", () => {
  const question: EvalQuestion = {
    id: "q1",
    question: "what?",
    relevant: [{ sourcePath: "a.md", start: 0, end: 10 }],
  };

  test("round-trips through jsonl", () => {
    expect(parseDataset(serializeDataset([question, question]))).toEqual([question, question]);
  });

  test("rejects a question without relevant spans", () => {
    expect(() => parseDataset('{"id":"q1","question":"what?","relevant":[]}')).toThrow("relevant spans");
  });
});

describe("generate", () => {
  const passage = (id: string, length: number): Chunk => {
    const { text, metadata } = chunkAt("a.md", 0, length);
    return { id, text, metadata };
  };

  test("sampling is deterministic per seed and skips short passages", () => {
    const chunks = [passage("a", 500), passage("b", 500), passage("c", 500), passage("short", 100)];
    const first = sampleChunks(chunks, "1").map((chunk) => chunk.id);
    expect(first).toHaveLength(3);
    expect(first).not.toContain("short");
    expect(sampleChunks(chunks, "1").map((chunk) => chunk.id)).toEqual(first);
  });

  test("reads the question out of the model reply", () => {
    expect(parseGenerated('```json\n{"question": "What is recall?"}\n```')).toBe("What is recall?");
    expect(parseGenerated('{"question": null}')).toBeUndefined();
    expect(parseGenerated('{"question": "null"}')).toBeUndefined();
    expect(parseGenerated("no json here")).toBeUndefined();
  });
});
