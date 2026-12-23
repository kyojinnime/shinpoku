export type ProviderProtocol = "openai" | "anthropic";

export interface ProviderInput {
  apiKey?: string;
  baseUrl: string;
  enabled?: boolean;
  model: string;
  name: string;
  priceIn?: number;
  priceOut?: number;
  priority?: number;
  protocol: ProviderProtocol;
}

export interface PublicProvider {
  baseUrl: string;
  enabled: boolean;
  id: string;
  isActive: boolean;
  keyMasked: string;
  keySet: boolean;
  model: string;
  name: string;
  priceIn: number;
  priceOut: number;
  priority: number;
  protocol: ProviderProtocol;
}

export interface SettingsDto {
  activeProviderId: string | null;
  budgetCapUsd: number;
  tavilyKeyMasked: string;
  tavilyKeySet: boolean;
  timezone: string;
}

export interface SettingsUpdateInput {
  activeProviderId?: string | null;
  budgetCapUsd?: number;
  tavilyKey?: string;
  timezone?: string;
}

export interface ProviderTestSuccess {
  budget: {
    budgetCapUsd: number;
    level: "ok" | "warning" | "blocked";
    percent: number;
    spentUsd: number;
  };
  costMicros: number;
  latencyMs: number;
  ok: true;
  reply: string;
  usage: {
    estimated: boolean;
    tokensIn: number;
    tokensOut: number;
  };
}

export interface ProviderTestFailure {
  error: {
    code: string;
    message: string;
    status: number | null;
  };
  latencyMs: number;
  ok: false;
}

export type ProviderTestResult = ProviderTestSuccess | ProviderTestFailure;

export interface ProviderPreset {
  baseUrl: string;
  id: string;
  label: string;
  name: string;
  note: string;
  protocol: ProviderProtocol;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "opencode-go",
    label: "OpenCode Go",
    name: "OpenCode Go",
    protocol: "openai",
    baseUrl: "https://opencode.ai/inference/go/openai/v1",
    note: "Langganan Go; endpoint OpenAI-compatible.",
  },
  {
    id: "opencode-console",
    label: "OpenCode Console",
    name: "OpenCode Console",
    protocol: "openai",
    baseUrl: "https://opencode.ai/inference/openai/v1",
    note: "Kredit pay-as-you-go OpenCode Console (endpoint OpenAI-compatible).",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    name: "OpenRouter",
    protocol: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    note: "Kredit pay-as-you-go OpenRouter.",
  },
  {
    id: "anthropic",
    label: "Anthropic API",
    name: "Anthropic API",
    protocol: "anthropic",
    baseUrl: "https://api.anthropic.com",
    note: "Claude Messages API langsung.",
  },
];
