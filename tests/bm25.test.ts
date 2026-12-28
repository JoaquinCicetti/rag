import { describe, expect, test } from "bun:test";
import { buildBm25Index, searchBm25, tokenize } from "../src/retrieval/bm25.ts";
import { reciprocalRankFusion } from "../src/retrieval/fusion.ts";

const positionsFor = (texts: Array<string>, query: string): Array<number> =>
  searchBm25(buildBm25Index(texts), query).map(({ position }) => position);

describe("tokenize", () => {
  test("ignores case, accents, punctuation and subscripts", () => {
    expect(tokenize("Humedad crítica: 14,5% de CO₂")).toEqual(["humedad", "critica", "14", "5", "de", "co2"]);
  });

  test("finds no words in empty text", () => {
    expect(tokenize(" … ")).toEqual([]);
  });
});

describe("BM25", () => {
  // N = 2, "rice" in one text, lengths 2 and 4: idf = ln(1 + 1.5/1.5), tf = 2.2 / (1 + 1.2 * (0.25 + 0.75 * 2/3)).
  test("scores a match with the published formula", () => {
    const [hit, ...others] = searchBm25(buildBm25Index(["rice kernels", "wheat stored in silos"]), "rice");
    expect(others).toEqual([]);
    expect(hit?.position).toBe(0);
    expect(hit?.score).toBeCloseTo((Math.log(2) * 2.2) / 1.9, 10);
  });

  test("a rare word outweighs a common one", () => {
    const texts = ["grain grain grain", "grain Mylona", "grain silo", "grain bag"];
    expect(positionsFor(texts, "grain Mylona")[0]).toBe(1);
  });

  test("prefers the shorter of two texts with the same match", () => {
    expect(positionsFor(["mold grows in very humid and warm stored grain", "mold grows"], "mold")).toEqual([1, 0]);
  });

  test("a word repeated in the question counts once", () => {
    const index = buildBm25Index(["rice", "wheat"]);
    expect(searchBm25(index, "rice rice")).toEqual(searchBm25(index, "rice"));
  });

  test("returns nothing when no word matches or there are no texts", () => {
    expect(positionsFor(["rice"], "wheat")).toEqual([]);
    expect(positionsFor([], "wheat")).toEqual([]);
  });
});

describe("reciprocalRankFusion", () => {
  test("a text both methods rank beats one that only leads a single list", () => {
    const byVector = [{ id: "a" }, { id: "b" }];
    const byWords = [{ id: "c" }, { id: "b" }];
    expect(reciprocalRankFusion([byVector, byWords], 60)).toEqual([
      { item: { id: "b" }, score: 1 / 62 + 1 / 62 },
      { item: { id: "a" }, score: 1 / 61 },
      { item: { id: "c" }, score: 1 / 61 },
    ]);
  });
});
