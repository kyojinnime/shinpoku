import type { ProviderProtocol } from "../../shared/settings";
import { anthropicAdapter } from "./anthropic";
import { openaiAdapter } from "./openai";
import type { AIAdapter } from "./types";

export function adapterForProtocol(protocol: ProviderProtocol): AIAdapter {
  return protocol === "anthropic" ? anthropicAdapter : openaiAdapter;
}

export type {
  AdapterProvider,
  AdapterRequest,
  AdapterResult,
  AdapterStreamEvent,
  AIAdapter,
  ChatMessage,
  ChatRole,
  TokenUsage,
  ToolCall,
  ToolDefinition,
} from "./types";
export {
  AdapterError,
  estimateMessagesTokens,
  estimateTokens,
  USER_AGENT,
} from "./types";
