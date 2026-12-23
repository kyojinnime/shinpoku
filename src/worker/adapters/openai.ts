import {
  fetchWithTimeout,
  httpErrorFromResponse,
  invalidResponseError,
  isRecord,
  readNumber,
  readString,
} from "./http";
import { readSse } from "./sse";
import type {
  AdapterProvider,
  AdapterRequest,
  AdapterResult,
  AdapterStreamEvent,
  AIAdapter,
  ChatMessage,
  TokenUsage,
  ToolCall,
  ToolDefinition,
} from "./types";
import {
  AdapterError,
  adapterRouteForOpenAI,
  estimateMessagesTokens,
  estimateTokens,
  USER_AGENT,
} from "./types";

function extractOpenAIUsage(usage: unknown): TokenUsage | null {
  if (!isRecord(usage)) {
    return null;
  }
  const tokensIn =
    readNumber(usage.prompt_tokens) ?? readNumber(usage.input_tokens);
  const tokensOut =
    readNumber(usage.completion_tokens) ?? readNumber(usage.output_tokens);
  if (tokensIn === undefined && tokensOut === undefined) {
    return null;
  }
  return {
    tokensIn: tokensIn ?? 0,
    tokensOut: tokensOut ?? 0,
    estimated: false,
  };
}

function toOpenAIMessages(messages: ChatMessage[]): unknown[] {
  return messages.map((message) => {
    if (message.role === "tool") {
      return {
        role: "tool",
        tool_call_id: message.toolCallId ?? "",
        content: message.content,
      };
    }
    if (message.role === "assistant" && message.toolCalls?.length) {
      return {
        role: "assistant",
        content: message.content || "",
        tool_calls: message.toolCalls.map((call) => ({
          id: call.id,
          type: "function",
          function: { name: call.name, arguments: call.arguments },
        })),
      };
    }
    return { role: message.role, content: message.content };
  });
}

function toOpenAITools(tools: ToolDefinition[]): unknown[] {
  return tools.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}

function buildBody(
  request: AdapterRequest,
  provider: AdapterProvider,
  stream: boolean
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: provider.model,
    messages: toOpenAIMessages(request.messages),
    stream,
  };
  if (stream) {
    body.stream_options = { include_usage: true };
  }
  if (request.maxTokens !== undefined) {
    body.max_tokens = request.maxTokens;
  }
  if (request.temperature !== undefined) {
    body.temperature = request.temperature;
  }
  if (request.tools && request.tools.length > 0) {
    body.tools = toOpenAITools(request.tools);
  }
  return body;
}

function buildHeaders(
  provider: AdapterProvider,
  request: AdapterRequest,
  stream: boolean
): Record<string, string> {
  return {
    Authorization: `Bearer ${provider.apiKey}`,
    "Content-Type": "application/json",
    "User-Agent": USER_AGENT,
    "x-opencode-session": request.sessionId,
    ...(stream ? { Accept: "text/event-stream" } : {}),
  };
}

async function postChat(
  request: AdapterRequest,
  provider: AdapterProvider,
  stream: boolean
): Promise<Response> {
  const response = await fetchWithTimeout(
    adapterRouteForOpenAI(provider.baseUrl),
    {
      method: "POST",
      headers: buildHeaders(provider, request, stream),
      body: JSON.stringify(buildBody(request, provider, stream)),
    },
    provider.id
  );
  if (!response.ok) {
    throw await httpErrorFromResponse(response, provider.id);
  }
  return response;
}

function estimateUsage(request: AdapterRequest, text: string): TokenUsage {
  return {
    tokensIn: estimateMessagesTokens(request.messages),
    tokensOut: estimateTokens(text),
    estimated: true,
  };
}

function parseOpenAIToolCalls(message: unknown): ToolCall[] | undefined {
  if (!(isRecord(message) && Array.isArray(message.tool_calls))) {
    return undefined;
  }
  const calls: ToolCall[] = [];
  for (const raw of message.tool_calls) {
    if (!(isRecord(raw) && isRecord(raw.function))) {
      continue;
    }
    const name = readString(raw.function.name);
    if (!name) {
      continue;
    }
    const rawArguments = raw.function.arguments;
    const args =
      typeof rawArguments === "string"
        ? rawArguments
        : JSON.stringify(rawArguments ?? {});
    calls.push({
      id: readString(raw.id) ?? `call_${calls.length}`,
      name,
      arguments: args,
    });
  }
  return calls.length > 0 ? calls : undefined;
}

async function generate(
  request: AdapterRequest,
  provider: AdapterProvider
): Promise<AdapterResult> {
  const response = await postChat(request, provider, false);
  let data: unknown;
  try {
    data = await response.json();
  } catch (error) {
    throw invalidResponseError(
      provider.id,
      "Respons provider bukan JSON yang valid.",
      error
    );
  }
  if (!isRecord(data)) {
    throw invalidResponseError(provider.id, "Respons provider tidak dikenal.");
  }
  const choices = Array.isArray(data.choices) ? data.choices : [];
  const [firstChoice] = choices;
  const message = isRecord(firstChoice) ? firstChoice.message : undefined;
  const text = isRecord(message) ? (readString(message.content) ?? "") : "";
  const toolCalls = parseOpenAIToolCalls(message);
  const usage = extractOpenAIUsage(data.usage);
  return {
    text,
    ...(usage ?? estimateUsage(request, text)),
    ...(toolCalls ? { toolCalls } : {}),
  };
}

interface PendingToolCall {
  args: string;
  id: string;
  name: string;
}

function parseStreamData(
  raw: string,
  providerId: string
): Record<string, unknown> | null {
  const data = raw.trim();
  if (!data || data === "[DONE]") {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(data);
    return isRecord(parsed) ? parsed : null;
  } catch (error) {
    throw invalidResponseError(
      providerId,
      "Potongan stream provider tidak valid.",
      error
    );
  }
}

function streamErrorFromChunk(
  parsed: Record<string, unknown>,
  providerId: string
): AdapterError {
  const message =
    readString(isRecord(parsed.error) ? parsed.error.message : undefined) ??
    "Provider mengirim error di tengah stream.";
  return new AdapterError(message, {
    code: "stream_error",
    providerId,
    retryable: true,
    status: 502,
  });
}

function collectToolDeltas(
  pendingCalls: Map<number, PendingToolCall>,
  delta: Record<string, unknown>
): void {
  if (!Array.isArray(delta.tool_calls)) {
    return;
  }
  for (const raw of delta.tool_calls) {
    if (!isRecord(raw)) {
      continue;
    }
    const index = typeof raw.index === "number" ? raw.index : pendingCalls.size;
    const current = pendingCalls.get(index) ?? { id: "", name: "", args: "" };
    if (typeof raw.id === "string") {
      current.id = raw.id;
    }
    if (isRecord(raw.function)) {
      const { name, arguments: rawArgs } = raw.function;
      if (typeof name === "string") {
        current.name += name;
      }
      if (typeof rawArgs === "string") {
        current.args += rawArgs;
      }
    }
    pendingCalls.set(index, current);
  }
}

function finalizeToolCalls(
  pendingCalls: Map<number, PendingToolCall>
): ToolCall[] | undefined {
  const calls = [...pendingCalls.entries()]
    .sort(([a], [b]) => a - b)
    .filter(([, call]) => call.name.length > 0)
    .map(([index, call]) => ({
      id: call.id || `call_${index}`,
      name: call.name,
      arguments: call.args || "{}",
    }));
  return calls.length > 0 ? calls : undefined;
}

async function* generateStream(
  request: AdapterRequest,
  provider: AdapterProvider
): AsyncGenerator<AdapterStreamEvent, void, void> {
  const response = await postChat(request, provider, true);
  if (!response.body) {
    throw invalidResponseError(provider.id, "Respons stream tanpa body.");
  }
  let text = "";
  let usage: TokenUsage | null = null;
  const pendingCalls = new Map<number, PendingToolCall>();

  for await (const event of readSse(response.body)) {
    const parsed = parseStreamData(event.data, provider.id);
    if (!parsed) {
      continue;
    }
    if (parsed.error) {
      throw streamErrorFromChunk(parsed, provider.id);
    }
    const chunkUsage = extractOpenAIUsage(parsed.usage);
    if (chunkUsage) {
      usage = chunkUsage;
    }
    const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
    const [choice] = choices;
    const delta = isRecord(choice) ? choice.delta : undefined;
    if (!isRecord(delta)) {
      continue;
    }
    const piece = readString(delta.content);
    if (piece) {
      text += piece;
      yield { type: "delta", text: piece };
    }
    collectToolDeltas(pendingCalls, delta);
  }

  const toolCalls = finalizeToolCalls(pendingCalls);
  yield {
    type: "done",
    usage: usage ?? estimateUsage(request, text),
    ...(toolCalls ? { toolCalls } : {}),
  };
}

export const openaiAdapter: AIAdapter = { generate, generateStream };
