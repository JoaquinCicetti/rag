import { afterEach, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LLM } from "../src/generation/llm.ts";
import { parseModelId, type ModelChoice } from "../src/generation/models.ts";
import { InvalidModelError, ModelSettings } from "../src/settings/modelSettings.ts";

const ENV_DEFAULT = "ollama:qwen3.5:35b";
const FREE_MODEL = "openrouter:meta-llama/llama-3.3-70b-instruct:free";
const dirs: Array<string> = [];

const llmFor = (choice: ModelChoice): LLM => ({
  model: choice.id,
  chat: async () => ({ text: "", model: choice.id }),
});

const settings = (hasOpenRouterKey: boolean = true): ModelSettings => {
  const dir = join(tmpdir(), `model-settings-${crypto.randomUUID()}`);
  dirs.push(dir);
  const freeOpenRouterModels = async (): Promise<Array<string>> => ["meta-llama/llama-3.3-70b-instruct:free"];
  return new ModelSettings({ file: join(dir, "models.json"), envDefault: ENV_DEFAULT, hasOpenRouterKey, llmFor, freeOpenRouterModels });
};

afterEach(async () => {
  const created = dirs.splice(0);
  await Promise.all(created.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("parseModelId", () => {
  test("splits on the first colon and keeps the model's own colons", () => {
    expect(parseModelId(FREE_MODEL)).toEqual({ id: FREE_MODEL, provider: "openrouter", model: "meta-llama/llama-3.3-70b-instruct:free" });
  });

  test("rejects unknown providers and empty models", () => {
    expect(parseModelId("openai:gpt-5")).toBeUndefined();
    expect(parseModelId("ollama:")).toBeUndefined();
    expect(parseModelId("qwen3.5")).toBeUndefined();
  });
});

describe("ModelSettings", () => {
  test("with no file the env model is the default and the only one offered", async () => {
    expect(await settings().read()).toEqual({ defaultModel: ENV_DEFAULT, offered: [ENV_DEFAULT] });
  });

  test("resolves the default when no model is requested", async () => {
    const llm = await settings().resolve();
    expect(llm.model).toBe(ENV_DEFAULT);
  });

  test("resolves a requested model once it is offered", async () => {
    const store = settings();
    await store.save({ defaultModel: ENV_DEFAULT, offered: [ENV_DEFAULT, FREE_MODEL] });
    const llm = await store.resolve(FREE_MODEL);
    expect(llm.model).toBe(FREE_MODEL);
  });

  test("refuses a model that is not offered", async () => {
    const attempt = settings().resolve("openrouter:openai/gpt-5");
    await expect(attempt).rejects.toThrow(new InvalidModelError('model "openrouter:openai/gpt-5" is not offered on this server'));
  });

  test("refuses openrouter models without a key", async () => {
    const attempt = settings(false).save({ defaultModel: FREE_MODEL, offered: [FREE_MODEL] });
    await expect(attempt).rejects.toThrow("set OPENROUTER_API_KEY before offering openrouter models");
  });

  test("refuses openrouter models that are not free", async () => {
    const attempt = settings().save({ defaultModel: ENV_DEFAULT, offered: [ENV_DEFAULT, "openrouter:openai/gpt-5"] });
    await expect(attempt).rejects.toThrow("only free OpenRouter models can be offered, not openai/gpt-5");
  });

  test("drops duplicate offered models", async () => {
    const saved = await settings().save({ defaultModel: ENV_DEFAULT, offered: [ENV_DEFAULT, ENV_DEFAULT] });
    expect(saved).toEqual({ defaultModel: ENV_DEFAULT, offered: [ENV_DEFAULT] });
  });
});
