import { config } from "../config.ts";
import { failedResponse } from "../generation/llm.ts";

export interface RerankResult {
  scores: Array<number>;
  totalTokens?: number;
  costUsd?: number;
}

export interface Reranker {
  readonly model: string;
  rerank(query: string, texts: Array<string>): Promise<RerankResult>;
}

export interface RerankerConnection {
  url: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
}

interface RerankItem {
  index: number;
  relevance_score: number;
}

interface RerankUsage {
  total_tokens?: number;
  cost?: number;
}

interface RerankResponse {
  results: Array<RerankItem>;
  usage?: RerankUsage;
}

const isRerankItem = (value: unknown): value is RerankItem =>
  typeof value === "object" &&
  value !== null &&
  "index" in value &&
  typeof value.index === "number" &&
  "relevance_score" in value &&
  Number.isFinite(value.relevance_score);

const isRerankResponse = (value: unknown): value is RerankResponse =>
  typeof value === "object" && value !== null && "results" in value && Array.isArray(value.results) && value.results.every(isRerankItem);

// The reply is sorted by relevance, so the scores go back to the order the texts were sent in.
const scoresInOrder = (results: Array<RerankItem>, expected: number): Array<number> => {
  const byIndex = new Map(results.map((item) => [item.index, item.relevance_score]));
  return Array.from({ length: expected }, (_, index) => {
    const score = byIndex.get(index);
    if (score === undefined) throw new Error(`rerank returned no score for text ${index} of ${expected}`);
    return score;
  });
};

// OpenRouter and llama.cpp's server answer the same request, so one client covers the remote and the local model.
export class HttpReranker implements Reranker {
  readonly model: string;
  private readonly url: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(connection: RerankerConnection) {
    this.url = connection.url;
    this.apiKey = connection.apiKey;
    this.model = connection.model;
    this.timeoutMs = connection.timeoutMs;
  }

  async rerank(query: string, texts: Array<string>): Promise<RerankResult> {
    const response = await fetch(`${this.url}/rerank`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: JSON.stringify({ model: this.model, query, documents: texts, top_n: texts.length }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) throw await failedResponse("rerank", response);
    const body: unknown = await response.json();
    if (!isRerankResponse(body)) throw new Error(`rerank returned no scores: ${JSON.stringify(body)}`);
    return {
      scores: scoresInOrder(body.results, texts.length),
      totalTokens: body.usage?.total_tokens,
      costUsd: body.usage?.cost,
    };
  }
}

export const createReranker = (): Reranker => {
  const { provider, url, model, timeoutMs } = config.rerank;
  if (provider === "llamacpp") return new HttpReranker({ url, apiKey: "", model, timeoutMs });
  if (!config.openrouter.apiKey) throw new Error("OPENROUTER_API_KEY is required for openrouter re-ranking");
  return new HttpReranker({ url: config.openrouter.url, apiKey: config.openrouter.apiKey, model, timeoutMs });
};
