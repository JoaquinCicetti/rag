import { config } from "../config.ts";
import {
  failedResponse,
  isToolArguments,
  parseInlineToolCalls,
  type ChatMessage,
  type ChatOptions,
  type LLM,
  type LLMConnection,
  type LLMResult,
  type LLMUsage,
  type ToolArguments,
  type ToolCall,
} from "./llm.ts";

interface OpenAIFunctionCall {
  name: string;
  arguments: string;
}

interface OpenAIToolCall {
  id: string;
  type: "function";
  function: OpenAIFunctionCall;
}

interface OpenAIMessage {
  role: string;
  content: string | null;
  tool_calls?: Array<OpenAIToolCall>;
  tool_call_id?: string;
}

interface OpenAIPromptDetails {
  cached_tokens?: number;
}

interface OpenAIUsage {
  prompt_tokens: number;
  completion_tokens: number;
  prompt_tokens_details?: OpenAIPromptDetails;
}

interface OpenAIChoice {
  message: OpenAIMessage;
}

interface OpenAIChatResponse {
  model: string;
  choices: Array<OpenAIChoice>;
  usage?: OpenAIUsage;
}

const toOpenAIToolCall = (call: ToolCall): OpenAIToolCall => ({
  id: call.id,
  type: "function",
  function: { name: call.name, arguments: JSON.stringify(call.arguments) },
});

export const toOpenAIMessage = (message: ChatMessage): OpenAIMessage => {
  if (message.role === "tool") return { role: "tool", content: message.content, tool_call_id: message.toolCallId };
  const toolCalls = message.toolCalls?.map(toOpenAIToolCall);
  return {
    role: message.role,
    content: message.content,
    ...(toolCalls && toolCalls.length > 0 && { tool_calls: toolCalls }),
  };
};

const parseArguments = (json: string): ToolArguments => {
  try {
    const parsed: unknown = JSON.parse(json);
    return isToolArguments(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const fromOpenAIToolCall = (call: OpenAIToolCall): ToolCall => ({
  id: call.id,
  name: call.function.name,
  arguments: parseArguments(call.function.arguments),
});

export const mapOpenAIUsage = (usage: OpenAIUsage): LLMUsage => ({
  inputTokens: usage.prompt_tokens,
  cachedInputTokens: usage.prompt_tokens_details?.cached_tokens,
  outputTokens: usage.completion_tokens,
});

export class OpenRouterLLM implements LLM {
  readonly model: string;
  private readonly url: string;
  private readonly apiKey: string;

  constructor(connection?: LLMConnection) {
    this.url = connection?.url ?? config.openrouter.url;
    this.apiKey = connection?.apiKey ?? config.openrouter.apiKey;
    this.model = connection?.model ?? config.llm.model;
    if (!this.apiKey) throw new Error("OPENROUTER_API_KEY is required for openrouter models");
  }

  async chat(messages: Array<ChatMessage>, options?: ChatOptions): Promise<LLMResult> {
    const tools = options?.tools?.map((tool) => ({ type: "function", function: tool }));
    const response = await fetch(`${this.url}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.apiKey}`,
        "x-title": "rag",
      },
      body: JSON.stringify({
        model: this.model,
        messages: messages.map(toOpenAIMessage),
        temperature: options?.temperature ?? 0,
        ...(tools && { tools }),
      }),
    });
    if (!response.ok) throw await failedResponse("openrouter", response);

    const data = (await response.json()) as OpenAIChatResponse;
    const message = data.choices[0]?.message;
    if (!message) throw new Error("openrouter returned no choices");

    const text = (message.content ?? "").trim();
    const nativeCalls = (message.tool_calls ?? []).map(fromOpenAIToolCall);
    const declaredTools = options?.tools;
    const inlineCalls = nativeCalls.length === 0 && declaredTools ? parseInlineToolCalls(text, declaredTools) : [];
    const toolCalls = [...nativeCalls, ...inlineCalls];
    return {
      text,
      model: data.model,
      usage: data.usage && mapOpenAIUsage(data.usage),
      ...(toolCalls.length > 0 && { toolCalls }),
    };
  }
}
