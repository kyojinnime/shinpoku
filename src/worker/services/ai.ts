import type { UsagePurpose } from "../../shared/usage";
import type {
  AdapterProvider,
  AdapterRequest,
  AdapterResult,
  AIAdapter,
  ChatMessage,
  TokenUsage,
  ToolCall,
  ToolDefinition,
} from "../adapters";
import { AdapterError, adapterForProtocol } from "../adapters";
import { allRows, firstRow, newId, nowIso, runQuery } from "../db";
import type { Env } from "../env";
import { decryptSecret } from "../lib/crypto";
import type { BudgetStatus } from "./budget";
import { getBudgetStatus } from "./budget";
import { recordUsage } from "./usage";

export class AIError extends Error {
  readonly code: string;
  readonly details?: unknown;
  readonly status: number;

  constructor(
    code: string,
    message: string,
    status: number,
    details?: unknown,
    options?: { cause?: unknown }
  ) {
    super(message, options);
    this.name = "AIError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface GenerateOptions {
  maxTokens?: number;
  messages: ChatMessage[];
  purpose: UsagePurpose;
  temperature?: number;
  tools?: ToolDefinition[];
}

export interface AIAttempt {
  code: string;
  message: string;
  providerId: string;
  providerName: string;
  status: number | null;
}

export interface AICallResult extends AdapterResult {
  budget: BudgetStatus;
  costMicros: number;
  model: string;
  providerId: string;
  providerName: string;
  warning: string | null;
}

export type AIStreamEvent =
  { text: string; type: "delta" } | { result: AICallResult; type: "done" };

interface ProviderRow {
  api_key_enc: string | null;
  base_url: string;
  enabled: number;
  id: string;
  model: string;
  name: string;
  price_in: number;
  price_out: number;
  priority: number;
  protocol: "openai" | "anthropic";
}

interface UsableProvider {
  config: AdapterProvider;
  row: ProviderRow;
}

type AIDatabase = Pick<Env, "APP_SECRET" | "DB">;

function budgetWarning(budget: BudgetStatus): string {
  return `Budget bulan ini terpakai ${budget.percent}% ($${budget.spentUsd.toFixed(2)} dari $${budget.budgetCapUsd.toFixed(2)}). Peringatan di 80%, panggilan AI diblokir di 100%.`;
}

export async function getOrCreateSessionId(db: D1Database): Promise<string> {
  const existing = await firstRow<{ value: string }>(
    db,
    "SELECT value FROM settings WHERE key = 'client_session_id'"
  );
  if (existing?.value) {
    return existing.value;
  }
  const id = newId();
  await runQuery(
    db,
    "INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('client_session_id', ?, ?)",
    id,
    nowIso()
  );
  const stored = await firstRow<{ value: string }>(
    db,
    "SELECT value FROM settings WHERE key = 'client_session_id'"
  );
  return stored?.value ?? id;
}

async function loadUsableProviders(
  db: D1Database,
  appSecret: string
): Promise<UsableProvider[]> {
  const rows = await allRows<ProviderRow>(
    db,
    "SELECT * FROM ai_providers WHERE enabled = 1 AND api_key_enc IS NOT NULL ORDER BY priority DESC, created_at ASC"
  );
  const activeRow = await firstRow<{ value: string }>(
    db,
    "SELECT value FROM settings WHERE key = 'active_provider_id'"
  );
  const activeId = activeRow?.value ?? null;
  const ordered = [
    ...rows.filter((row) => row.id === activeId),
    ...rows.filter((row) => row.id !== activeId),
  ];
  const usable: UsableProvider[] = [];
  for (const row of ordered) {
    try {
      // biome-ignore lint/performance/noAwaitInLoops: dekripsi WebCrypto berurutan per provider
      const apiKey = await decryptSecret(row.api_key_enc ?? "", appSecret);
      usable.push({
        row,
        config: {
          id: row.id,
          name: row.name,
          protocol: row.protocol,
          baseUrl: row.base_url,
          model: row.model,
          apiKey,
        },
      });
    } catch {
      // Provider dengan key yang tidak bisa didekripsi dilewati (fallback ke berikutnya).
    }
  }
  return usable;
}

async function assertCallable(
  env: AIDatabase
): Promise<{ providers: UsableProvider[]; sessionId: string }> {
  const budget = await getBudgetStatus(env.DB);
  if (budget.level === "blocked") {
    throw new AIError(
      "budget_exceeded",
      `Budget AI bulan ini sudah habis ($${budget.spentUsd.toFixed(2)} dari $${budget.budgetCapUsd.toFixed(2)}). Naikkan budget di Pengaturan atau tunggu bulan berikutnya.`,
      402,
      { budget }
    );
  }
  const providers = await loadUsableProviders(env.DB, env.APP_SECRET);
  if (providers.length === 0) {
    throw new AIError(
      "no_provider",
      "Belum ada provider AI aktif yang punya API key. Tambahkan di Pengaturan.",
      400
    );
  }
  const sessionId = await getOrCreateSessionId(env.DB);
  return { providers, sessionId };
}

function allFailedError(attempts: AIAttempt[]): AIError {
  const summary = attempts
    .map((attempt) => `${attempt.providerName}: ${attempt.message}`)
    .join("; ");
  return new AIError(
    "all_providers_failed",
    attempts.length > 0
      ? `Semua provider AI gagal. ${summary}`
      : "Semua provider AI gagal.",
    502,
    { attempts }
  );
}

function toAttempt(provider: UsableProvider, error: AdapterError): AIAttempt {
  return {
    providerId: provider.row.id,
    providerName: provider.row.name,
    code: error.code,
    message: error.message,
    status: error.status,
  };
}

async function finalizeUsage(
  env: AIDatabase,
  provider: UsableProvider,
  options: GenerateOptions,
  usage: TokenUsage,
  text: string,
  toolCalls?: ToolCall[]
): Promise<AICallResult> {
  const recorded = await recordUsage(env.DB, {
    purpose: options.purpose,
    providerId: provider.row.id,
    model: provider.row.model,
    tokensIn: usage.tokensIn,
    tokensOut: usage.tokensOut,
    estimated: usage.estimated,
    priceIn: provider.row.price_in,
    priceOut: provider.row.price_out,
  });
  const budget = await getBudgetStatus(env.DB);
  return {
    text,
    tokensIn: usage.tokensIn,
    tokensOut: usage.tokensOut,
    estimated: usage.estimated,
    providerId: provider.row.id,
    providerName: provider.row.name,
    model: provider.row.model,
    costMicros: recorded.costMicros,
    budget,
    warning: budget.level === "warning" ? budgetWarning(budget) : null,
    ...(toolCalls ? { toolCalls } : {}),
  };
}

export async function generateAI(
  env: AIDatabase,
  options: GenerateOptions
): Promise<AICallResult> {
  const { providers, sessionId } = await assertCallable(env);
  const attempts: AIAttempt[] = [];
  const request: AdapterRequest = {
    messages: options.messages,
    sessionId,
    maxTokens: options.maxTokens,
    temperature: options.temperature,
    tools: options.tools,
  };

  for (const provider of providers) {
    const adapter: AIAdapter = adapterForProtocol(provider.row.protocol);
    try {
      // biome-ignore lint/performance/noAwaitInLoops: fallback provider harus dicoba berurutan
      const result = await adapter.generate(request, provider.config);
      return await finalizeUsage(
        env,
        provider,
        options,
        result,
        result.text,
        result.toolCalls
      );
    } catch (error) {
      if (error instanceof AdapterError) {
        attempts.push(toAttempt(provider, error));
        continue;
      }
      throw error;
    }
  }

  throw allFailedError(attempts);
}

export async function* streamAI(
  env: AIDatabase,
  options: GenerateOptions
): AsyncGenerator<AIStreamEvent, void, void> {
  const { providers, sessionId } = await assertCallable(env);
  const attempts: AIAttempt[] = [];
  const request: AdapterRequest = {
    messages: options.messages,
    sessionId,
    maxTokens: options.maxTokens,
    temperature: options.temperature,
    tools: options.tools,
  };

  for (const provider of providers) {
    const adapter = adapterForProtocol(provider.row.protocol);
    let emitted = false;
    let collected = "";
    try {
      // biome-ignore lint/performance/noAwaitInLoops: fallback provider harus dicoba berurutan, satu stream per provider
      for await (const event of adapter.generateStream(
        request,
        provider.config
      )) {
        if (event.type === "delta") {
          emitted = true;
          collected += event.text;
          yield { type: "delta", text: event.text };
        } else {
          const result = await finalizeUsage(
            env,
            provider,
            options,
            event.usage,
            collected,
            event.toolCalls
          );
          yield { type: "done", result };
          return;
        }
      }
      throw new AdapterError("Stream berakhir tanpa usage.", {
        code: "invalid_response",
        providerId: provider.row.id,
        retryable: false,
        status: null,
      });
    } catch (error) {
      if (emitted) {
        if (error instanceof AdapterError) {
          throw new AIError(
            "stream_interrupted",
            `Stream terputus: ${error.message}`,
            502,
            { attempts, providerId: provider.row.id },
            { cause: error }
          );
        }
        throw error;
      }
      if (error instanceof AdapterError) {
        attempts.push(toAttempt(provider, error));
        continue;
      }
      throw error;
    }
  }

  throw allFailedError(attempts);
}
