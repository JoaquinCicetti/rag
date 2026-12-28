import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { formatTrace } from "../src/observability/format.ts";
import { Trace } from "../src/observability/trace.ts";
import { LexicalIndex } from "../src/retrieval/lexical.ts";
import { retrieve, type RetrieveDeps } from "../src/retrieval/retrieve.ts";
import { parseSearchStrategy } from "../src/retrieval/strategy.ts";
import type { RetrievedChunk } from "../src/types.ts";
import { chunk, embedder, failingReranker, lexicalOf, rerankerScoring, storeOf } from "./retrieval.fixtures.ts";

afterEach(() => {
  mock.restore();
});

const idsOf = (chunks: Array<RetrievedChunk>): Array<string> => chunks.map(({ id }) => id);

const byVector = [chunk("a", 0.9), chunk("b", 0.8), chunk("c", 0.7), chunk("d", 0.6)];
const byWords = [chunk("e", 7), chunk("c", 5)];

const deps: RetrieveDeps = { embedder, store: storeOf(byVector), lexical: lexicalOf(byWords) };

describe("retrieve", () => {
  test("vector returns the vector order alone", async () => {
    const { chunks, timings } = await retrieve("q", deps, { strategy: "vector", topK: 2 });
    expect(chunks).toEqual([chunk("a", 0.9), chunk("b", 0.8)]);
    expect(timings.rerankMs).toBeUndefined();
  });

  test("bm25 never embeds the question", async () => {
    const embed = spyOn(embedder, "embedWithStats");
    const { chunks } = await retrieve("q", deps, { strategy: "bm25", topK: 2 });
    expect(chunks).toEqual(byWords);
    expect(embed).not.toHaveBeenCalled();
  });

  test("hybrid lifts the chunk both methods found, even from below the top k", async () => {
    const { chunks } = await retrieve("q", deps, { strategy: "hybrid", topK: 2, candidates: 4 });
    expect(chunks).toEqual([
      { ...chunk("c", 0.7), score: 1 / 63 + 1 / 62 },
      { ...chunk("a", 0.9), score: 1 / 61 },
    ]);
  });

  test("rerank brings up a chunk that vector search left below the top k", async () => {
    const reranker = rerankerScoring(new Map([["text d", 5], ["text a", 1]]));
    const { chunks } = await retrieve("q", { ...deps, reranker }, { strategy: "rerank", topK: 2, candidates: 4 });
    expect(chunks).toEqual([
      { ...chunk("d", 0.6), rerankScore: 5 },
      { ...chunk("a", 0.9), rerankScore: 1 },
    ]);
  });

  test("rerank never sees chunks beyond the candidates", async () => {
    const reranker = rerankerScoring(new Map([["text d", 9], ["text b", 1]]));
    const { chunks } = await retrieve("q", { ...deps, reranker }, { strategy: "rerank", topK: 3, candidates: 3 });
    expect(idsOf(chunks)).toEqual(["b", "a", "c"]);
  });

  test("rerank returns as many chunks as asked when top k is larger than the candidates", async () => {
    const reranker = rerankerScoring(new Map([["text d", 1]]));
    const { chunks } = await retrieve("q", { ...deps, reranker }, { strategy: "rerank", topK: 4, candidates: 2 });
    expect(idsOf(chunks)).toEqual(["d", "a", "b", "c"]);
  });

  test("hybrid-rerank can pick a chunk only the words found", async () => {
    const reranker = rerankerScoring(new Map([["text e", 5]]));
    const { chunks } = await retrieve("q", { ...deps, reranker }, { strategy: "hybrid-rerank", topK: 1, candidates: 4 });
    expect(idsOf(chunks)).toEqual(["e"]);
  });

  test("the search box keeps the first stage and spends no re-ranking request", async () => {
    const reranker = rerankerScoring(new Map([["text d", 5]]));
    const asked = spyOn(reranker, "rerank");
    const { chunks } = await retrieve("q", { ...deps, reranker }, { strategy: "rerank", topK: 2, skipRerank: true });
    expect(idsOf(chunks)).toEqual(["a", "b"]);
    expect(asked).not.toHaveBeenCalled();
  });

  test("answers in the first order when the re-ranker fails", async () => {
    const logged = spyOn(console, "error").mockImplementation(() => {});
    const { chunks } = await retrieve("q", { ...deps, reranker: failingReranker }, { strategy: "rerank", topK: 2, candidates: 4 });
    expect(chunks).toEqual([chunk("a", 0.9), chunk("b", 0.8)]);
    expect(logged).toHaveBeenCalledWith("re-ranking failed, keeping the vector order: rerank failed (429): quota used up");
  });

  test("fails instead of falling back when the evaluation asks for it", async () => {
    const options = { strategy: "rerank", topK: 2, candidates: 4, failOnRerankError: true } as const;
    await expect(retrieve("q", { ...deps, reranker: failingReranker }, options)).rejects.toThrow("rerank failed (429): quota used up");
  });

  test("refuses to re-rank without a re-ranker", async () => {
    await expect(retrieve("q", deps, { strategy: "rerank" })).rejects.toThrow("this search strategy needs a re-ranker");
  });

  test("traces every stage and where each chunk stood before re-ranking", async () => {
    const trace = new Trace("ask", "q");
    const reranker = rerankerScoring(new Map([["text b", 2], ["text a", 1]]));
    await retrieve("q", { ...deps, reranker }, { strategy: "rerank", topK: 1, candidates: 2, trace });
    const record = trace.finish();
    expect(record.spans.map(({ name }) => name)).toEqual(["embed", "search", "rerank"]);
    expect(record.spans[2]?.attrs).toEqual({
      model: "test-reranker",
      candidates: 2,
      totalTokens: 120,
      costUsd: 0,
      hits: [
        { id: "b", score: 2, previousRank: 2 },
        { id: "a", score: 1, previousRank: 1 },
      ],
    });
    expect(formatTrace(record)).toContain("test-reranker  2 candidates  120 tok");
  });
});

describe("LexicalIndex", () => {
  const rice = { ...chunk("rice", 0), text: "rice kernels" };
  const wheat = { ...chunk("wheat", 0), text: "wheat kernels", metadata: { ...chunk("wheat", 0).metadata, sourceId: "other" } };

  test("reads the chunks once while the copy is fresh and again when it is old", async () => {
    let now = 0;
    const store = storeOf([rice]);
    const read = spyOn(store, "allChunks");
    const lexical = new LexicalIndex(store, () => now);
    await Promise.all([lexical.search("rice", 5), lexical.search("rice", 5)]);
    now = 59_999;
    await lexical.search("rice", 5);
    expect(read).toHaveBeenCalledTimes(1);
    now = 60_000;
    await lexical.search("rice", 5);
    expect(read).toHaveBeenCalledTimes(2);
  });

  test("loads again after a failed load", async () => {
    const store = storeOf([rice]);
    spyOn(store, "allChunks").mockRejectedValueOnce(new Error("qdrant down"));
    const lexical = new LexicalIndex(store, () => 0);
    await expect(lexical.search("rice", 5)).rejects.toThrow("qdrant down");
    const found = await lexical.search("rice", 5);
    expect(idsOf(found)).toEqual(["rice"]);
  });

  test("applies the source filter before cutting to the top k", async () => {
    const lexical = new LexicalIndex(storeOf([rice, wheat]), () => 0);
    const found = await lexical.search("kernels", 1, { sourceId: "other" });
    expect(idsOf(found)).toEqual(["wheat"]);
  });
});

test("an unknown search strategy is refused", () => {
  expect(() => parseSearchStrategy("bm52")).toThrow(
    'search strategy must be one of vector, bm25, hybrid, rerank, hybrid-rerank, got "bm52"',
  );
});
