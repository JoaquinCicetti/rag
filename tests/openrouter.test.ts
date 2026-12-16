import { afterEach, describe, expect, mock, test } from "bun:test";
import type { ChatMessage, ToolDefinition } from "../src/generation/llm.ts";
import { OpenRouterLLM } from "../src/generation/openrouter.ts";
import { parseFreeModels } from "../src/generation/openrouterCatalog.ts";

const URL_BASE = "https://openrouter.test/api/v1";
const MODEL = "meta-llama/llama-3.3-70b-instruct:free";
const originalFetch = globalThis.fetch;

const SEARCH_TOOL: ToolDefinition = {
  name: "search",
  description: "Search papers",
  parameters: { type: "object", properties: { query: { type: "string" } } },
};

interface RecordedRequest {
  url: string;
  headers: Headers;
  body: unknown;
}

const stubFetch = (status: number, reply: unknown): Array<RecordedRequest> => {
  const requests: Array<RecordedRequest> = [];
  const fake = mock(async (input: string | URL | Request, init?: RequestInit) => {
    const body: unknown = JSON.parse(String(init?.body));
    requests.push({ url: String(input), headers: new Headers(init?.headers), body });
    return new Response(JSON.stringify(reply), { status });
  });
  globalThis.fetch = Object.assign(fake, { preconnect: originalFetch.preconnect });
  return requests;
};

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const llm = (): OpenRouterLLM => new OpenRouterLLM({ url: URL_BASE, apiKey: "key", model: MODEL });

describe("OpenRouterLLM", () => {
  test("sends an openai style request with the tools and the conversation", async () => {
    const requests = stubFetch(200, { model: MODEL, choices: [{ message: { role: "assistant", content: "done" } }] });
    const messages: Array<ChatMessage> = [
      { role: "user", content: "find rag papers" },
      { role: "assistant", content: "", toolCalls: [{ id: "call_1", name: "search", arguments: { query: "rag" } }] },
      { role: "tool", content: "3 hits", toolCallId: "call_1", toolName: "search" },
    ];
    await llm().chat(messages, { tools: [SEARCH_TOOL] });

    expect(requests[0]!.url).toBe(`${URL_BASE}/chat/completions`);
    expect(requests[0]!.headers.get("authorization")).toBe("Bearer key");
    expect(requests[0]!.body).toEqual({
      model: MODEL,
      temperature: 0,
      tools: [{ type: "function", function: SEARCH_TOOL }],
      messages: [
        { role: "user", content: "find rag papers" },
        { role: "assistant", content: "", tool_calls: [{ id: "call_1", type: "function", function: { name: "search", arguments: '{"query":"rag"}' } }] },
        { role: "tool", content: "3 hits", tool_call_id: "call_1" },
      ],
    });
  });

  test("reads tool calls and usage from the reply", async () => {
    stubFetch(200, {
      model: MODEL,
      choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "call_2", type: "function", function: { name: "search", arguments: '{"query":"bm25"}' } }] } }],
      usage: { prompt_tokens: 120, completion_tokens: 8, prompt_tokens_details: { cached_tokens: 100 } },
    });
    const result = await llm().chat([{ role: "user", content: "go" }], { tools: [SEARCH_TOOL] });
    expect(result).toEqual({
      text: "",
      model: MODEL,
      usage: { inputTokens: 120, cachedInputTokens: 100, outputTokens: 8 },
      toolCalls: [{ id: "call_2", name: "search", arguments: { query: "bm25" } }],
    });
  });

  test("reports the status and body of a failed call", async () => {
    stubFetch(429, { error: "rate limited" });
    await expect(llm().chat([{ role: "user", content: "go" }])).rejects.toThrow('openrouter failed (429): {"error":"rate limited"}');
  });

  test("needs an api key", () => {
    expect(() => new OpenRouterLLM({ url: URL_BASE, apiKey: "", model: MODEL })).toThrow("OPENROUTER_API_KEY is required for openrouter models");
  });
});

const TEXT_ONLY = { output_modalities: ["text"] };
const TEXT_AND_AUDIO = { output_modalities: ["text", "audio"] };
const FREE = { prompt: "0", completion: "0" };

describe("parseFreeModels", () => {
  test("keeps only models free for both prompt and completion, sorted by name", () => {
    const models = parseFreeModels({
      data: [
        { id: "z/paid", name: "Paid", pricing: { prompt: "0.000001", completion: "0.000002" }, architecture: TEXT_ONLY },
        { id: "b/free:free", name: "Beta", context_length: 32768, pricing: FREE, supported_parameters: ["tools"], architecture: TEXT_ONLY },
        { id: "a/free:free", name: "Alpha", context_length: 8192, pricing: FREE, architecture: TEXT_ONLY },
      ],
    });
    expect(models).toEqual([
      { id: "a/free:free", name: "Alpha", contextLength: 8192, supportsTools: false },
      { id: "b/free:free", name: "Beta", contextLength: 32768, supportsTools: true },
    ]);
  });

  test("drops free models that write anything besides text", () => {
    const models = parseFreeModels({
      data: [
        { id: "google/lyria-4", name: "Lyria", context_length: 1048576, pricing: FREE, architecture: TEXT_AND_AUDIO },
        { id: "a/unknown:free", name: "Unknown", context_length: 8192, pricing: FREE },
        { id: "a/text:free", name: "Text", context_length: 8192, pricing: FREE, architecture: TEXT_ONLY },
      ],
    });
    expect(models).toEqual([{ id: "a/text:free", name: "Text", contextLength: 8192, supportsTools: false }]);
  });
});
