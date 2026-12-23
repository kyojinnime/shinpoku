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

function buildBody(
  request: AdapterRequest,
  provider: AdapterProvider,
  stream: boolean
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: provider.model,
    messages: request.messages,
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
  const usage = extractOpenAIUsage(data.usage);
  return {
    text,
    ...(usage ?? estimateUsage(request, text)),
  };
}

function parseStreamData(raw: string, providerId: string): unknown {
  const data = raw.trim();
  if (!data || data === "[DONE]") {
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

function readDeltaText(parsed: Record<string, unknown>): string | undefined {
  const { choices } = parsed;
  if (!Array.isArray(choices)) {
    return undefined;
  }
  const [choice] = choices;
  if (!(isRecord(choice) && isRecord(choice.delta))) {
    return undefined;
  }
  return readString(choice.delta.content);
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
  for await (const event of readSse(response.body)) {
    const parsed = parseStreamData(event.data, provider.id);
    if (!isRecord(parsed)) {
      continue;
    }
    if (parsed.error) {
      throw streamErrorFromChunk(parsed, provider.id);
    }
    const chunkUsage = extractOpenAIUsage(parsed.usage);
    if (chunkUsage) {
      usage = chunkUsage;
    }
    const piece = readDeltaText(parsed);
    if (piece) {
      text += piece;
      yield { type: "delta", text: piece };
    }
  }
  yield { type: "done", usage: usage ?? estimateUsage(request, text) };
}

export const openaiAdapter: AIAdapter = { generate, generateStream };
