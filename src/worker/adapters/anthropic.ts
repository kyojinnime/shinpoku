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
  adapterRouteForAnthropic,
  estimateMessagesTokens,
  estimateTokens,
  USER_AGENT,
} from "./types";

const ANTHROPIC_VERSION = "2026-10-21";
const DEFAULT_MAX_TOKENS = 2048;

function extractAnthropicUsage(usage: unknown): TokenUsage | null {
  if (!isRecord(usage)) {
    return null;
  }
  const tokensIn = readNumber(usage.input_tokens);
  const tokensOut = readNumber(usage.output_tokens);
  if (tokensIn === undefined && tokensOut === undefined) {
    return null;
  }
  return {
    tokensIn: tokensIn ?? 0,
    tokensOut: tokensOut ?? 0,
    estimated: false,
  };
}

function parseArgsObject(argumentsText: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(argumentsText);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function toAnthropicAssistantContent(message: ChatMessage): unknown {
  if (!message.toolCalls?.length) {
    return message.content;
  }
  const blocks: Record<string, unknown>[] = [];
  if (message.content) {
    blocks.push({ type: "text", text: message.content });
  }
  for (const call of message.toolCalls) {
    blocks.push({
      type: "tool_use",
      id: call.id,
      name: call.name,
      input: parseArgsObject(call.arguments),
    });
  }
  return blocks;
}

function toAnthropicConversation(
  messages: ChatMessage[]
): { content: unknown; role: "user" | "assistant" }[] {
  const out: { content: unknown; role: "user" | "assistant" }[] = [];
  let pendingToolResults: Record<string, unknown>[] = [];
  const flushToolResults = () => {
    if (pendingToolResults.length > 0) {
      out.push({ role: "user", content: pendingToolResults });
      pendingToolResults = [];
    }
  };
  for (const message of messages) {
    if (message.role === "system") {
      continue;
    }
    if (message.role === "tool") {
      pendingToolResults.push({
        type: "tool_result",
        tool_use_id: message.toolCallId ?? "",
        content: message.content,
      });
      continue;
    }
    flushToolResults();
    if (message.role === "assistant") {
      out.push({
        role: "assistant",
        content: toAnthropicAssistantContent(message),
      });
    } else {
      out.push({ role: "user", content: message.content });
    }
  }
  flushToolResults();
  return out;
}

function toAnthropicTools(tools: ToolDefinition[]): unknown[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.parameters,
  }));
}

function buildBody(
  request: AdapterRequest,
  provider: AdapterProvider,
  stream: boolean
): Record<string, unknown> {
  const systemParts: string[] = [];
  for (const message of request.messages) {
    if (message.role === "system") {
      systemParts.push(message.content);
    }
  }
  const body: Record<string, unknown> = {
    model: provider.model,
    max_tokens: request.maxTokens ?? DEFAULT_MAX_TOKENS,
    messages: toAnthropicConversation(request.messages),
    stream,
  };
  if (systemParts.length > 0) {
    body.system = systemParts.join("\n\n");
  }
  if (request.temperature !== undefined) {
    body.temperature = request.temperature;
  }
  if (request.tools && request.tools.length > 0) {
    body.tools = toAnthropicTools(request.tools);
  }
  return body;
}

function buildHeaders(
  provider: AdapterProvider,
  request: AdapterRequest,
  stream: boolean
): Record<string, string> {
  // OpenCode memakai Authorization: Bearer untuk endpoint Anthropic-compatible;
  // Anthropic langsung memakai x-api-key. Kirim keduanya agar keduanya jalan.
  return {
    Authorization: `Bearer ${provider.apiKey}`,
    "Content-Type": "application/json",
    "User-Agent": USER_AGENT,
    "anthropic-version": ANTHROPIC_VERSION,
    "x-api-key": provider.apiKey,
    "x-opencode-session": request.sessionId,
    ...(stream ? { Accept: "text/event-stream" } : {}),
  };
}

async function postMessages(
  request: AdapterRequest,
  provider: AdapterProvider,
  stream: boolean
): Promise<Response> {
  const response = await fetchWithTimeout(
    adapterRouteForAnthropic(provider.baseUrl),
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

function parseAnthropicBlocks(blocks: unknown[]): {
  text: string;
  toolCalls?: ToolCall[];
} {
  const textParts: string[] = [];
  const toolCalls: ToolCall[] = [];
  for (const block of blocks) {
    if (!isRecord(block)) {
      continue;
    }
    if (block.type === "text") {
      const text = readString(block.text);
      if (text) {
        textParts.push(text);
      }
      continue;
    }
    if (block.type === "tool_use") {
      const name = readString(block.name);
      if (!name) {
        continue;
      }
      const id = readString(block.id) ?? `toolu_${toolCalls.length}`;
      const input = isRecord(block.input) ? block.input : {};
      toolCalls.push({ id, name, arguments: JSON.stringify(input) });
    }
  }
  return {
    text: textParts.join(""),
    ...(toolCalls.length > 0 ? { toolCalls } : {}),
  };
}

async function generate(
  request: AdapterRequest,
  provider: AdapterProvider
): Promise<AdapterResult> {
  const response = await postMessages(request, provider, false);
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
  const blocks = Array.isArray(data.content) ? data.content : [];
  const { text, toolCalls } = parseAnthropicBlocks(blocks);
  const usage = extractAnthropicUsage(data.usage);
  return {
    text,
    ...(usage ?? estimateUsage(request, text)),
    ...(toolCalls ? { toolCalls } : {}),
  };
}

function streamErrorFromType(
  providerId: string,
  errorType: string | undefined,
  message: string
): AdapterError {
  const retryableTypes = new Set([
    "overloaded_error",
    "rate_limit_error",
    "api_error",
    "timeout_error",
  ]);
  const retryable = errorType ? retryableTypes.has(errorType) : true;
  let status: number | null = 502;
  if (errorType === "overloaded_error") {
    status = 529;
  } else if (errorType === "rate_limit_error") {
    status = 429;
  } else if (
    errorType === "invalid_request_error" ||
    errorType === "authentication_error"
  ) {
    status = errorType === "authentication_error" ? 401 : 400;
  }
  return new AdapterError(message, {
    code: errorType ?? "stream_error",
    providerId,
    retryable,
    status,
  });
}

function parseStreamPayload(raw: string, providerId: string): unknown {
  const data = raw.trim();
  if (!data) {
    return null;
  }
  try {
    return JSON.parse(data);
  } catch (error) {
    throw invalidResponseError(
      providerId,
      "Potongan stream provider tidak valid.",
      error
    );
  }
}

function isErrorEvent(eventName: string, parsed: unknown): boolean {
  return eventName === "error" || (isRecord(parsed) && parsed.type === "error");
}

function streamErrorFromPayload(
  providerId: string,
  parsed: unknown
): AdapterError {
  const errorBody =
    isRecord(parsed) && isRecord(parsed.error) ? parsed.error : null;
  const errorType = errorBody ? readString(errorBody.type) : undefined;
  const message =
    (errorBody ? readString(errorBody.message) : undefined) ??
    "Provider mengirim error di tengah stream.";
  return streamErrorFromType(providerId, errorType, message);
}

interface UsageUpdate {
  tokensIn?: number;
  tokensOut?: number;
}

function readUsageUpdate(parsed: unknown): UsageUpdate | null {
  if (!isRecord(parsed)) {
    return null;
  }
  if (parsed.type === "message_start" && isRecord(parsed.message)) {
    const usage = extractAnthropicUsage(parsed.message.usage);
    if (!usage) {
      return null;
    }
    const { tokensIn, tokensOut } = usage;
    return {
      tokensIn,
      tokensOut: tokensOut > 0 ? tokensOut : undefined,
    };
  }
  if (parsed.type === "message_delta" && isRecord(parsed.usage)) {
    const { input_tokens, output_tokens } = parsed.usage;
    return {
      tokensIn: readNumber(input_tokens),
      tokensOut: readNumber(output_tokens),
    };
  }
  return null;
}

function readDeltaText(parsed: unknown): string | undefined {
  if (
    !isRecord(parsed) ||
    parsed.type !== "content_block_delta" ||
    !isRecord(parsed.delta)
  ) {
    return undefined;
  }
  const { type, text } = parsed.delta;
  return type === "text_delta" ? readString(text) : undefined;
}

interface PendingAnthropicTool {
  id: string;
  name: string;
  partialJson: string;
}

function collectAnthropicToolEvent(
  parsed: unknown,
  pendingTools: Map<number, PendingAnthropicTool>
): void {
  if (!isRecord(parsed)) {
    return;
  }
  const index = typeof parsed.index === "number" ? parsed.index : 0;
  if (parsed.type === "content_block_start" && isRecord(parsed.content_block)) {
    if (parsed.content_block.type === "tool_use") {
      pendingTools.set(index, {
        id: readString(parsed.content_block.id) ?? `toolu_${index}`,
        name: readString(parsed.content_block.name) ?? "",
        partialJson: "",
      });
    }
    return;
  }
  if (
    parsed.type === "content_block_delta" &&
    isRecord(parsed.delta) &&
    parsed.delta.type === "input_json_delta"
  ) {
    const entry = pendingTools.get(index);
    if (entry) {
      entry.partialJson += readString(parsed.delta.partial_json) ?? "";
    }
  }
}

function finalizeAnthropicTools(
  pendingTools: Map<number, PendingAnthropicTool>
): ToolCall[] | undefined {
  const calls = [...pendingTools.entries()]
    .sort(([a], [b]) => a - b)
    .filter(([, tool]) => tool.name.length > 0)
    .map(([index, tool]) => ({
      id: tool.id || `toolu_${index}`,
      name: tool.name,
      arguments: tool.partialJson.trim() ? tool.partialJson : "{}",
    }));
  return calls.length > 0 ? calls : undefined;
}

async function* generateStream(
  request: AdapterRequest,
  provider: AdapterProvider
): AsyncGenerator<AdapterStreamEvent, void, void> {
  const response = await postMessages(request, provider, true);
  if (!response.body) {
    throw invalidResponseError(provider.id, "Respons stream tanpa body.");
  }
  let text = "";
  let tokensIn: number | undefined;
  let tokensOut: number | undefined;
  const pendingTools = new Map<number, PendingAnthropicTool>();

  for await (const event of readSse(response.body)) {
    const parsed = parseStreamPayload(event.data, provider.id);
    if (isErrorEvent(event.event, parsed)) {
      throw streamErrorFromPayload(provider.id, parsed);
    }
    const update = readUsageUpdate(parsed);
    if (update) {
      const { tokensIn: nextTokensIn, tokensOut: nextTokensOut } = update;
      if (nextTokensIn !== undefined) {
        tokensIn = nextTokensIn;
      }
      if (nextTokensOut !== undefined) {
        tokensOut = nextTokensOut;
      }
    }
    const piece = readDeltaText(parsed);
    if (piece) {
      text += piece;
      yield { type: "delta", text: piece };
    }
    collectAnthropicToolEvent(parsed, pendingTools);
  }

  const toolCalls = finalizeAnthropicTools(pendingTools);
  if (tokensIn === undefined || tokensOut === undefined) {
    yield {
      type: "done",
      usage: estimateUsage(request, text),
      ...(toolCalls ? { toolCalls } : {}),
    };
    return;
  }
  yield {
    type: "done",
    usage: { tokensIn, tokensOut, estimated: false },
    ...(toolCalls ? { toolCalls } : {}),
  };
}

export const anthropicAdapter: AIAdapter = { generate, generateStream };
