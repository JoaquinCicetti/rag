import { afterEach, describe, expect, mock, test } from "bun:test";
import { HttpReranker } from "../src/retrieval/reranker.ts";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

interface RecordedRequest {
  url: string;
  authorization: string | null;
  body: unknown;
}

const stubFetch = (status: number, body: unknown): Array<RecordedRequest> => {
  const requests: Array<RecordedRequest> = [];
  const fake = mock(async (input: string | URL | Request, init?: RequestInit) => {
    const sent: unknown = JSON.parse(String(init?.body));
    requests.push({ url: String(input), authorization: new Headers(init?.headers).get("authorization"), body: sent });
    return new Response(JSON.stringify(body), { status });
  });
  globalThis.fetch = Object.assign(fake, { preconnect: originalFetch.preconnect });
  return requests;
};

const MODEL = "nvidia/nemotron-3.5-rerank-8b:free";
const remote = new HttpReranker({ url: "https://openrouter.test/api/v1", apiKey: "key", model: MODEL, timeoutMs: 1000 });
const local = new HttpReranker({ url: "http://llama.test/v1", apiKey: "", model: "bge-reranker-v2-m3", timeoutMs: 1000 });

describe("HttpReranker", () => {
  test("sends the question with every text and returns the scores in the order sent", async () => {
    const requests = stubFetch(200, {
      results: [
        { index: 1, relevance_score: 0.14 },
        { index: 0, relevance_score: -3.2 },
      ],
      usage: { total_tokens: 40, cost: 0 },
    });
    const result = await remote.rerank("q", ["first", "second"]);
    expect(result).toEqual({ scores: [-3.2, 0.14], totalTokens: 40, costUsd: 0 });
    expect(requests).toEqual([
      {
        url: "https://openrouter.test/api/v1/rerank",
        authorization: "Bearer key",
        body: { model: MODEL, query: "q", documents: ["first", "second"], top_n: 2 },
      },
    ]);
  });

  test("sends no credentials to a local server", async () => {
    const requests = stubFetch(200, { results: [{ index: 0, relevance_score: 1 }] });
    await local.rerank("q", ["only"]);
    expect(requests[0]?.url).toBe("http://llama.test/v1/rerank");
    expect(requests[0]?.authorization).toBeNull();
  });

  test("refuses a reply that leaves a text without a score", async () => {
    stubFetch(200, { results: [{ index: 0, relevance_score: 1 }] });
    await expect(remote.rerank("q", ["first", "second"])).rejects.toThrow("rerank returned no score for text 1 of 2");
  });

  test("refuses a reply without results", async () => {
    stubFetch(200, { error: { message: "no provider" } });
    await expect(remote.rerank("q", ["first"])).rejects.toThrow('rerank returned no scores: {"error":{"message":"no provider"}}');
  });

  test("reports the status and body of a failed request", async () => {
    stubFetch(429, { error: "quota" });
    await expect(remote.rerank("q", ["first"])).rejects.toThrow('rerank failed (429): {"error":"quota"}');
  });

  test("gives up after the timeout", async () => {
    const never = mock(
      (_input: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("timed out")));
        }),
    );
    globalThis.fetch = Object.assign(never, { preconnect: originalFetch.preconnect });
    const hasty = new HttpReranker({ url: "http://llama.test/v1", apiKey: "", model: "m", timeoutMs: 1 });
    await expect(hasty.rerank("q", ["first"])).rejects.toThrow("timed out");
  });
});
