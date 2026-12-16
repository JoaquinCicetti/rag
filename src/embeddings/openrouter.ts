import { config } from "../config.ts";
import { failedResponse } from "../generation/llm.ts";
import type { EmbedKind, EmbedResult, EmbedStats, Embedder } from "./embedder.ts";

export interface OpenRouterEmbedderConnection {
  url?: string;
  apiKey?: string;
  model?: string;
  dim?: number;
  batchSize?: number;
  documentType?: string;
  queryType?: string;
}

interface OpenRouterEmbedding {
  index: number;
  embedding: Array<number>;
}

interface OpenRouterEmbedUsage {
  prompt_tokens?: number;
}

interface OpenRouterEmbedResponse {
  data: Array<OpenRouterEmbedding>;
  usage?: OpenRouterEmbedUsage;
}

const RATE_LIMITED = 429;
const DEFAULT_RETRY_SECONDS = 5;
const MAX_RETRY_SECONDS = 60;

const isEmbedResponse = (value: unknown): value is OpenRouterEmbedResponse =>
  typeof value === "object" && value !== null && "data" in value && Array.isArray(value.data);

const retryDelayMs = (response: Response): number => {
  const header = response.headers.get("retry-after");
  const seconds = header === null ? DEFAULT_RETRY_SECONDS : Number(header);
  const usable = Number.isFinite(seconds) ? seconds : DEFAULT_RETRY_SECONDS;
  return Math.min(usable, MAX_RETRY_SECONDS) * 1000;
};

export class OpenRouterEmbedder implements Embedder {
  readonly model: string;
  readonly dim: number;
  private readonly url: string;
  private readonly apiKey: string;
  private readonly batchSize: number;
  private readonly documentType: string;
  private readonly queryType: string;

  constructor(connection?: OpenRouterEmbedderConnection) {
    this.url = connection?.url ?? config.openrouter.url;
    this.apiKey = connection?.apiKey ?? config.openrouter.apiKey;
    this.model = connection?.model ?? config.embeddings.model;
    this.dim = connection?.dim ?? config.embeddings.dim;
    this.batchSize = connection?.batchSize ?? config.embeddings.batchSize;
    this.documentType = connection?.documentType ?? config.embeddings.documentType;
    this.queryType = connection?.queryType ?? config.embeddings.queryType;
    if (!this.apiKey) throw new Error("OPENROUTER_API_KEY is required for openrouter embeddings");
  }

  async embed(texts: Array<string>): Promise<Array<Array<number>>> {
    const result = await this.embedWithStats(texts);
    return result.embeddings;
  }

  async embedOne(text: string): Promise<Array<number>> {
    const [embedding] = await this.embed([text]);
    if (!embedding) throw new Error("empty embedding");
    return embedding;
  }

  async embedWithStats(texts: Array<string>, kind?: EmbedKind): Promise<EmbedResult> {
    const startedAt = performance.now();
    const embeddings: Array<Array<number>> = [];
    const stats: EmbedStats = { batches: 0, inputTokens: 0, loadMs: 0, totalMs: 0 };
    for (let i = 0; i < texts.length; i += this.batchSize) {
      const batch = texts.slice(i, i + this.batchSize);
      const data = await this.embedBatch(batch, kind ?? "document");
      embeddings.push(...this.vectorsOf(data, batch.length));
      stats.batches++;
      stats.inputTokens += data.usage?.prompt_tokens ?? 0;
    }
    stats.totalMs = performance.now() - startedAt;
    return { embeddings, stats };
  }

  private async embedBatch(batch: Array<string>, kind: EmbedKind): Promise<OpenRouterEmbedResponse> {
    const first = await this.post(batch, kind);
    const response = first.status === RATE_LIMITED ? await this.retryAfter(first, batch, kind) : first;
    if (!response.ok) throw await failedResponse("openrouter embed", response);
    const body: unknown = await response.json();
    if (!isEmbedResponse(body)) throw new Error(`openrouter embed returned no embeddings: ${JSON.stringify(body)}`);
    return body;
  }

  private async retryAfter(response: Response, batch: Array<string>, kind: EmbedKind): Promise<Response> {
    await response.body?.cancel();
    await Bun.sleep(retryDelayMs(response));
    return this.post(batch, kind);
  }

  private post(batch: Array<string>, kind: EmbedKind): Promise<Response> {
    const inputType = kind === "query" ? this.queryType : this.documentType;
    const body = {
      model: this.model,
      input: batch,
      dimensions: this.dim,
      ...(inputType ? { input_type: inputType } : {}),
    };
    return fetch(`${this.url}/embeddings`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify(body),
    });
  }

  private vectorsOf(data: OpenRouterEmbedResponse, expected: number): Array<Array<number>> {
    if (data.data.length !== expected) {
      throw new Error(`openrouter returned ${data.data.length} embeddings for ${expected} inputs`);
    }
    const ordered = [...data.data].sort((first, second) => first.index - second.index);
    const vectors = ordered.map((item) => item.embedding);
    const wrongSize = vectors.find((vector) => vector.length !== this.dim);
    if (wrongSize) {
      throw new Error(`embedding dim mismatch: model ${this.model} returned ${wrongSize.length}, EMBED_DIM=${this.dim}`);
    }
    return vectors;
  }
}
