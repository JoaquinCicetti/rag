import { afterEach, describe, expect, mock, test } from "bun:test";
import { OpenRouterEmbedder } from "../src/embeddings/openrouter.ts";

const URL_BASE = "https://openrouter.test/api/v1";
const MODEL = "nvidia/nemotron-3.5-embed-1b:free";
const DIM = 3;
const originalFetch = globalThis.fetch;

interface StubReply {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

interface RecordedRequest {
  url: string;
  headers: Headers;
  body: unknown;
}

const stubFetch = (replies: Array<StubReply>): Array<RecordedRequest> => {
  const requests: Array<RecordedRequest> = [];
  const fake = mock(async (input: string | URL | Request, init?: RequestInit) => {
    const body: unknown = JSON.parse(String(init?.body));
    requests.push({ url: String(input), headers: new Headers(init?.headers), body });
    const reply = replies[requests.length - 1] ?? replies[replies.length - 1]!;
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: reply.headers });
  });
  globalThis.fetch = Object.assign(fake, { preconnect: originalFetch.preconnect });
  return requests;
};

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const vector = (seed: number): Array<number> => [seed, seed, seed];

const ok = (seeds: Array<number>, tokens: number): StubReply => ({
  status: 200,
  body: { data: seeds.map((seed, index) => ({ index, embedding: vector(seed) })), usage: { prompt_tokens: tokens } },
});

const embedder = (batchSize: number): OpenRouterEmbedder =>
  new OpenRouterEmbedder({
    url: URL_BASE,
    apiKey: "key",
    model: MODEL,
    dim: DIM,
    batchSize,
    documentType: "search_document",
    queryType: "search_query",
  });

describe("OpenRouterEmbedder", () => {
  test("sends documents in batches with the document input type", async () => {
    const requests = stubFetch([ok([1, 2], 10), ok([3], 4)]);
    const result = await embedder(2).embedWithStats(["a", "b", "c"]);

    expect(requests.map((request) => request.body)).toEqual([
      { model: MODEL, input: ["a", "b"], dimensions: DIM, input_type: "search_document" },
      { model: MODEL, input: ["c"], dimensions: DIM, input_type: "search_document" },
    ]);
    expect(requests[0]!.url).toBe(`${URL_BASE}/embeddings`);
    expect(requests[0]!.headers.get("authorization")).toBe("Bearer key");
    expect(result.embeddings).toEqual([vector(1), vector(2), vector(3)]);
    expect(result.stats.batches).toBe(2);
    expect(result.stats.inputTokens).toBe(14);
  });

  test("sends a question with the query input type", async () => {
    const requests = stubFetch([ok([1], 2)]);
    await embedder(8).embedWithStats(["what is rag?"], "query");
    expect(requests[0]!.body).toEqual({ model: MODEL, input: ["what is rag?"], dimensions: DIM, input_type: "search_query" });
  });

  test("leaves the input type out when none is configured", async () => {
    const requests = stubFetch([ok([1], 2)]);
    const plain = new OpenRouterEmbedder({ url: URL_BASE, apiKey: "key", model: MODEL, dim: DIM, batchSize: 8, documentType: "", queryType: "" });
    await plain.embedWithStats(["a"]);
    expect(requests[0]!.body).toEqual({ model: MODEL, input: ["a"], dimensions: DIM });
  });

  test("orders the vectors by the index the reply gives", async () => {
    stubFetch([{ status: 200, body: { data: [{ index: 1, embedding: vector(2) }, { index: 0, embedding: vector(1) }] } }]);
    const vectors = await embedder(8).embed(["first", "second"]);
    expect(vectors).toEqual([vector(1), vector(2)]);
  });

  test("refuses vectors of another size than EMBED_DIM", async () => {
    stubFetch([{ status: 200, body: { data: [{ index: 0, embedding: [1, 2] }] } }]);
    await expect(embedder(8).embed(["a"])).rejects.toThrow(`embedding dim mismatch: model ${MODEL} returned 2, EMBED_DIM=${DIM}`);
  });

  test("retries once after a rate limit", async () => {
    const limited: StubReply = { status: 429, body: { error: "rate limited" }, headers: { "retry-after": "0" } };
    const requests = stubFetch([limited, ok([1], 2)]);
    const vectors = await embedder(8).embed(["a"]);
    expect(requests.length).toBe(2);
    expect(vectors).toEqual([vector(1)]);
  });

  test("fails with the status and body when the rate limit lasts", async () => {
    const limited: StubReply = { status: 429, body: { error: "rate limited" }, headers: { "retry-after": "0" } };
    stubFetch([limited, limited]);
    await expect(embedder(8).embed(["a"])).rejects.toThrow('openrouter embed failed (429): {"error":"rate limited"}');
  });

  test("fails on a reply without embeddings", async () => {
    stubFetch([{ status: 200, body: { error: { message: "no provider" } } }]);
    await expect(embedder(8).embed(["a"])).rejects.toThrow('openrouter embed returned no embeddings: {"error":{"message":"no provider"}}');
  });

  test("needs an api key", () => {
    expect(() => new OpenRouterEmbedder({ url: URL_BASE, apiKey: "", model: MODEL, dim: DIM })).toThrow(
      "OPENROUTER_API_KEY is required for openrouter embeddings",
    );
  });
});
