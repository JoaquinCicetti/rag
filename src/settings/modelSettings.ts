import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { config } from "../config.ts";
import type { LLM } from "../generation/llm.ts";
import { envDefaultModel, llmFor, parseModelId, type ModelChoice } from "../generation/models.ts";
import { freeModels } from "../generation/openrouterCatalog.ts";

export interface ModelSettingsData {
  defaultModel: string;
  offered: Array<string>;
}

export interface ModelSettingsOptions {
  file: string;
  envDefault: string;
  hasOpenRouterKey: boolean;
  llmFor: (choice: ModelChoice) => LLM;
  freeOpenRouterModels: () => Promise<Array<string>>;
}

export class InvalidModelError extends Error {}

const MAX_OFFERED = 50;

const isStringArray = (value: unknown): value is Array<string> =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const isSettingsData = (value: unknown): value is ModelSettingsData => {
  if (typeof value !== "object" || value === null) return false;
  if (!("defaultModel" in value) || !("offered" in value)) return false;
  return typeof value.defaultModel === "string" && isStringArray(value.offered);
};

export class ModelSettings {
  constructor(private readonly options: ModelSettingsOptions) {}

  async read(): Promise<ModelSettingsData> {
    const file = Bun.file(this.options.file);
    const exists = await file.exists();
    if (!exists) return this.envSettings();
    const stored: unknown = await file.json().catch(() => undefined);
    return isSettingsData(stored) ? stored : this.envSettings();
  }

  async save(input: unknown): Promise<ModelSettingsData> {
    const settings = this.validate(input);
    await this.requireFreeOpenRouterModels(settings.offered);
    await mkdir(dirname(this.options.file), { recursive: true });
    await Bun.write(this.options.file, JSON.stringify(settings, null, 2));
    return settings;
  }

  async offered(): Promise<Array<ModelChoice>> {
    const settings = await this.read();
    return settings.offered.flatMap((id) => {
      const choice = parseModelId(id);
      return choice ? [choice] : [];
    });
  }

  async resolve(requestedId?: string): Promise<LLM> {
    const settings = await this.read();
    const id = requestedId?.trim() || settings.defaultModel;
    const choice = parseModelId(id);
    const isOffered = choice !== undefined && settings.offered.includes(choice.id);
    if (!choice || !isOffered) throw new InvalidModelError(`model "${id}" is not offered on this server`);
    return this.options.llmFor(choice);
  }

  private envSettings(): ModelSettingsData {
    const id = this.options.envDefault;
    return { defaultModel: id, offered: [id] };
  }

  private validate(input: unknown): ModelSettingsData {
    if (!isSettingsData(input)) throw new InvalidModelError("send defaultModel as a string and offered as a list of strings");
    if (input.offered.length === 0) throw new InvalidModelError("offer at least one model");
    if (input.offered.length > MAX_OFFERED) throw new InvalidModelError(`offer at most ${MAX_OFFERED} models`);

    const offered = [...new Set(input.offered.map((id) => this.validChoice(id).id))];
    const defaultModel = this.validChoice(input.defaultModel).id;
    if (!offered.includes(defaultModel)) throw new InvalidModelError("the default model must be one of the offered models");
    return { defaultModel, offered };
  }

  private async requireFreeOpenRouterModels(offered: Array<string>): Promise<void> {
    const remote = offered.flatMap((id) => {
      const choice = parseModelId(id);
      return choice?.provider === "openrouter" ? [choice.model] : [];
    });
    if (remote.length === 0) return;
    const free = await this.options.freeOpenRouterModels();
    const paid = remote.filter((model) => !free.includes(model));
    if (paid.length > 0) throw new InvalidModelError(`only free OpenRouter models can be offered, not ${paid.join(", ")}`);
  }

  private validChoice(id: string): ModelChoice {
    const choice = parseModelId(id);
    if (!choice) throw new InvalidModelError(`"${id}" is not a model id like provider:model`);
    const missingKey = choice.provider === "openrouter" && !this.options.hasOpenRouterKey;
    if (missingKey) throw new InvalidModelError("set OPENROUTER_API_KEY before offering openrouter models");
    return choice;
  }
}

const freeModelIds = async (): Promise<Array<string>> => {
  const models = await freeModels();
  return models.map((model) => model.id);
};

export const createModelSettings = (): ModelSettings =>
  new ModelSettings({
    file: config.settings.file,
    envDefault: envDefaultModel(),
    hasOpenRouterKey: config.openrouter.apiKey !== "",
    llmFor,
    freeOpenRouterModels: freeModelIds,
  });
