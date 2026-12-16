import { config } from "../config.ts";
import { OllamaEmbedder } from "./ollama.ts";
import { OpenRouterEmbedder } from "./openrouter.ts";

export type EmbedKind = "document" | "query";

export interface EmbedStats {
  batches: number;
  inputTokens: number;
  loadMs: number;
  totalMs: number;
}

export interface EmbedResult {
  embeddings: Array<Array<number>>;
  stats: EmbedStats;
}

export interface Embedder {
  readonly model: string;
  readonly dim: number;
  embed(texts: Array<string>): Promise<Array<Array<number>>>;
  embedOne(text: string): Promise<Array<number>>;
  embedWithStats(texts: Array<string>, kind?: EmbedKind): Promise<EmbedResult>;
}

export const createEmbedder = (): Embedder => {
  if (config.embeddings.provider === "openrouter") return new OpenRouterEmbedder();
  return new OllamaEmbedder();
};
