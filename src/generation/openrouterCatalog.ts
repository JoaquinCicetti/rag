import { config } from "../config.ts";
import { failedResponse } from "./llm.ts";

export interface CatalogModel {
  id: string;
  name: string;
  contextLength: number;
  supportsTools: boolean;
}

interface OpenRouterPricing {
  prompt?: string;
  completion?: string;
}

interface OpenRouterModel {
  id: string;
  name?: string;
  context_length?: number;
  pricing?: OpenRouterPricing;
  supported_parameters?: Array<string>;
}

interface OpenRouterModelList {
  data: Array<OpenRouterModel>;
}

const CACHE_MS = 10 * 60 * 1000;
const FREE_PRICE = "0";

const isFree = (model: OpenRouterModel): boolean =>
  model.pricing?.prompt === FREE_PRICE && model.pricing?.completion === FREE_PRICE;

const toCatalogModel = (model: OpenRouterModel): CatalogModel => ({
  id: model.id,
  name: model.name ?? model.id,
  contextLength: model.context_length ?? 0,
  supportsTools: model.supported_parameters?.includes("tools") ?? false,
});

export const parseFreeModels = (list: OpenRouterModelList): Array<CatalogModel> => {
  const free = list.data.filter(isFree).map(toCatalogModel);
  return free.sort((first, second) => first.name.localeCompare(second.name));
};

interface CachedCatalog {
  models: Array<CatalogModel>;
  fetchedAt: number;
}

let cached: CachedCatalog | undefined;

export const freeModels = async (): Promise<Array<CatalogModel>> => {
  if (!config.openrouter.apiKey) return [];
  const previous = cached;
  const isFresh = previous !== undefined && Date.now() - previous.fetchedAt < CACHE_MS;
  if (isFresh) return previous.models;

  const response = await fetch(`${config.openrouter.url}/models`);
  if (!response.ok) throw await failedResponse("openrouter models", response);
  const list = (await response.json()) as OpenRouterModelList;
  const models = parseFreeModels(list);
  cached = { models, fetchedAt: Date.now() };
  return models;
};
