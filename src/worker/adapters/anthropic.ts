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
  TokenUsage,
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

function buildBody(
  request: AdapterRequest,
  provider: AdapterProvider,
  stream: boolean
): Record<string, unknown> {
  const systemParts: string[] = [];
  const conversation: Array<{ content: string; role: string }> = [];
  for (const message of request.messages) {
    if (message.role === "system") {
      systemParts.push(message.content);
    } else {
      conversation.push({ role: message.role, content: message.content });
    }
  }
  const body: Record<string, unknown> = {
    model: provider.model,
    max_tokens: request.maxTokens ?? DEFAULT_MAX_TOKENS,
    messages: conversation,
    stream,
  };
  if (systemParts.length > 0) {
    body.system = systemParts.join("\n\n");
  }
  if (request.temperature !== undefined) {
    body.temperature = request.temperature;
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
  const textParts: string[] = [];
  for (const block of blocks) {
    if (isRecord(block) && block.type === "text") {
      const text = readString(block.text);
      if (text) {
        textParts.push(text);
      }
    }
  }
  const text = textParts.join("");
  const usage = extractAnthropicUsage(data.usage);
  return {
    text,
    ...(usage ?? estimateUsage(request, text)),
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
  }

  if (tokensIn === undefined || tokensOut === undefined) {
    yield { type: "done", usage: estimateUsage(request, text) };
    return;
  }
  yield {
    type: "done",
    usage: { tokensIn, tokensOut, estimated: false },
  };
}

export const anthropicAdapter: AIAdapter = { generate, generateStream };
