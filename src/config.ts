import { parseStrategy } from "./ingest/chunk.ts";
import { parseSearchStrategy } from "./retrieval/strategy.ts";

const env = (key: string, fallback: string): string => {
  const value = process.env[key];
  return value === undefined || value === "" ? fallback : value;
};
const envInt = (key: string, fallback: number): number => {
  const parsed = Number.parseInt(env(key, String(fallback)), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const PROVIDERS = ["ollama", "anthropic", "openrouter"] as const;
export type Provider = (typeof PROVIDERS)[number];

export const isProvider = (value: string): value is Provider => PROVIDERS.some((provider) => provider === value);

const parseProvider = (value: string): Provider => {
  if (isProvider(value)) return value;
  throw new Error(`LLM_PROVIDER must be one of ${PROVIDERS.join(", ")}, got "${value}"`);
};

export const EMBED_PROVIDERS = ["ollama", "openrouter"] as const;
export type EmbedProvider = (typeof EMBED_PROVIDERS)[number];

const isEmbedProvider = (value: string): value is EmbedProvider => EMBED_PROVIDERS.some((provider) => provider === value);

const parseEmbedProvider = (value: string): EmbedProvider => {
  if (isEmbedProvider(value)) return value;
  throw new Error(`EMBED_PROVIDER must be one of ${EMBED_PROVIDERS.join(", ")}, got "${value}"`);
};

export const RERANK_PROVIDERS = ["openrouter", "llamacpp"] as const;
export type RerankProvider = (typeof RERANK_PROVIDERS)[number];

const isRerankProvider = (value: string): value is RerankProvider => RERANK_PROVIDERS.some((provider) => provider === value);

const parseRerankProvider = (value: string): RerankProvider => {
  if (isRerankProvider(value)) return value;
  throw new Error(`RERANK_PROVIDER must be one of ${RERANK_PROVIDERS.join(", ")}, got "${value}"`);
};

export const config = {
  qdrant: {
    url: env("QDRANT_URL", "http://127.0.0.1:6333"),
    collection: env("QDRANT_COLLECTION", "documents"),
  },
  ollama: {
    url: env("OLLAMA_URL", "http://127.0.0.1:11434"),
  },
  embeddings: {
    provider: parseEmbedProvider(env("EMBED_PROVIDER", "ollama")),
    model: env("EMBED_MODEL", "bge-m3"),
    dim: envInt("EMBED_DIM", 1024),
    batchSize: envInt("EMBED_BATCH_SIZE", 16),
    documentType: env("EMBED_DOCUMENT_TYPE", "search_document"),
    queryType: env("EMBED_QUERY_TYPE", "search_query"),
  },
  llm: {
    provider: parseProvider(env("LLM_PROVIDER", "ollama")),
    model: env("LLM_MODEL", "qwen3.5:35b"),
    anthropicModel: env("ANTHROPIC_MODEL", "claude-sonnet-5"),
    anthropicApiKey: env("ANTHROPIC_API_KEY", ""),
  },
  openrouter: {
    url: env("OPENROUTER_URL", "https://openrouter.ai/api/v1"),
    apiKey: env("OPENROUTER_API_KEY", ""),
  },
  settings: {
    file: env("SETTINGS_FILE", "data/settings/models.json"),
  },
  chunking: {
    strategy: parseStrategy(env("CHUNK_STRATEGY", "fixed")),
    semanticPercentile: envInt("CHUNK_SEMANTIC_PERCENTILE", 90),
    size: envInt("CHUNK_SIZE", 1000),
    overlap: envInt("CHUNK_OVERLAP", 200),
  },
  retrieval: {
    topK: envInt("TOP_K", 5),
    strategy: parseSearchStrategy(env("SEARCH_STRATEGY", "vector")),
    candidates: envInt("SEARCH_CANDIDATES", 20),
  },
  rerank: {
    provider: parseRerankProvider(env("RERANK_PROVIDER", "openrouter")),
    model: env("RERANK_MODEL", "nvidia/nemotron-3.5-rerank-8b:free"),
    url: env("RERANK_URL", "http://127.0.0.1:8081/v1"),
    timeoutMs: envInt("RERANK_TIMEOUT_MS", 8000),
  },
  context: {
    maxChars: envInt("CONTEXT_MAX_CHARS", 12000),
  },
  api: {
    host: env("API_HOST", "127.0.0.1"),
    port: envInt("PORT", 3000),
    adminPassword: env("ADMIN_PASSWORD", ""),
    adminTotpSecret: env("ADMIN_TOTP_SECRET", ""),
    askEnabled: env("ASK_ENABLED", "true") !== "false",
    askPerMinute: envInt("ASK_PER_MINUTE", 5),
    askPerDay: envInt("ASK_PER_DAY", 50),
  },
  remote: {
    maxBytes: envInt("REMOTE_MAX_BYTES", 20_000_000),
    timeoutMs: envInt("REMOTE_TIMEOUT_MS", 30_000),
  },
  papers: {
    dir: env("PAPERS_DIR", "data/papers"),
    contactEmail: env("CONTACT_EMAIL", ""),
    maxSteps: envInt("PAPERS_MAX_STEPS", 12),
  },
  traces: {
    enabled: env("TRACES_ENABLED", "true") !== "false",
    dir: env("TRACE_DIR", "data/traces"),
  },
} as const;

export type Config = typeof config;
