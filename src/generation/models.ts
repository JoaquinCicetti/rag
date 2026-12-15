import { config, isProvider, type Provider } from "../config.ts";
import { AnthropicLLM, OllamaLLM, type LLM } from "./llm.ts";
import { OpenRouterLLM } from "./openrouter.ts";

export interface ModelChoice {
  id: string;
  provider: Provider;
  model: string;
}

export const modelId = (provider: Provider, model: string): string => `${provider}:${model}`;

export const parseModelId = (id: string): ModelChoice | undefined => {
  const separator = id.indexOf(":");
  if (separator <= 0) return undefined;
  const provider = id.slice(0, separator);
  const model = id.slice(separator + 1).trim();
  if (!isProvider(provider) || model === "") return undefined;
  return { id: modelId(provider, model), provider, model };
};

export const envDefaultModel = (): string => {
  const provider = config.llm.provider;
  const model = provider === "anthropic" ? config.llm.anthropicModel : config.llm.model;
  return modelId(provider, model);
};

const buildLLM = (choice: ModelChoice): LLM => {
  const connection = { model: choice.model };
  switch (choice.provider) {
    case "anthropic":
      return new AnthropicLLM(connection);
    case "openrouter":
      return new OpenRouterLLM(connection);
    case "ollama":
      return new OllamaLLM(connection);
  }
};

const cache = new Map<string, LLM>();

export const llmFor = (choice: ModelChoice): LLM => {
  const cached = cache.get(choice.id);
  if (cached) return cached;
  const llm = buildLLM(choice);
  cache.set(choice.id, llm);
  return llm;
};

export const createLLM = (): LLM => {
  const choice = parseModelId(envDefaultModel());
  if (!choice) throw new Error(`invalid model "${envDefaultModel()}"`);
  return llmFor(choice);
};
