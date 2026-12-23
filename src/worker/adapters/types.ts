import type { ProviderProtocol } from "../../shared/settings";

export const USER_AGENT = "shinpoku/0.1";

export type ChatRole = "system" | "user" | "assistant" | "tool";

export interface ToolCall {
  arguments: string;
  id: string;
  name: string;
}

export interface ToolDefinition {
  description: string;
  name: string;
  parameters: Record<string, unknown>;
}

export interface ChatMessage {
  content: string;
  role: ChatRole;
  toolCallId?: string;
  toolCalls?: ToolCall[];
  toolName?: string;
}

export interface AdapterProvider {
  apiKey: string;
  baseUrl: string;
  id: string;
  model: string;
  name: string;
  protocol: ProviderProtocol;
}

export interface AdapterRequest {
  maxTokens?: number;
  messages: ChatMessage[];
  sessionId: string;
  temperature?: number;
  tools?: ToolDefinition[];
}

export interface TokenUsage {
  estimated: boolean;
  tokensIn: number;
  tokensOut: number;
}

export interface AdapterResult extends TokenUsage {
  text: string;
  toolCalls?: ToolCall[];
}

export type AdapterStreamEvent =
  | { text: string; type: "delta" }
  | { toolCalls?: ToolCall[]; type: "done"; usage: TokenUsage };

export interface AIAdapter {
  generate: (
    request: AdapterRequest,
    provider: AdapterProvider
  ) => Promise<AdapterResult>;
  generateStream: (
    request: AdapterRequest,
    provider: AdapterProvider
  ) => AsyncGenerator<AdapterStreamEvent, void, void>;
}

export interface AdapterErrorOptions {
  cause?: unknown;
  code: string;
  providerId: string;
  retryable: boolean;
  status?: number | null;
}

export class AdapterError extends Error {
  readonly code: string;
  readonly providerId: string;
  readonly retryable: boolean;
  readonly status: number | null;

  constructor(message: string, options: AdapterErrorOptions) {
    super(message, { cause: options.cause });
    this.name = "AdapterError";
    this.code = options.code;
    this.providerId = options.providerId;
    this.retryable = options.retryable;
    this.status = options.status ?? null;
  }
}

export function estimateTokens(text: string): number {
  if (!text) {
    return 0;
  }
  return Math.max(1, Math.ceil(text.length / 4));
}

export function estimateMessagesTokens(messages: ChatMessage[]): number {
  let total = 0;
  for (const message of messages) {
    total += 4 + estimateTokens(message.content);
    if (message.toolCalls) {
      total += estimateTokens(JSON.stringify(message.toolCalls));
    }
  }
  return total;
}

export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 429 || status >= 500;
}

const TRAILING_SLASHES = /\/+$/u;

export function adapterRouteForOpenAI(baseUrl: string): string {
  const base = baseUrl.replace(TRAILING_SLASHES, "");
  return base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
}

export function adapterRouteForAnthropic(baseUrl: string): string {
  const base = baseUrl.replace(TRAILING_SLASHES, "");
  if (base.endsWith("/messages")) {
    return base;
  }
  if (base.endsWith("/v1")) {
    return `${base}/messages`;
  }
  return `${base}/v1/messages`;
}
