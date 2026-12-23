import type { ProviderTestResult } from "../../shared/settings";
import { AdapterError, adapterForProtocol } from "../adapters";
import { firstRow } from "../db";
import { decryptSecret } from "../lib/crypto";
import { getOrCreateSessionId } from "./ai";
import { getBudgetStatus } from "./budget";
import { SettingsError } from "./settings";
import { recordUsage } from "./usage";

interface ProviderRow {
  api_key_enc: string | null;
  base_url: string;
  enabled: number;
  id: string;
  model: string;
  name: string;
  price_in: number;
  price_out: number;
  protocol: "openai" | "anthropic";
}

const TEST_PROMPT = "Balas hanya dengan satu kata: OK";
const TEST_MAX_TOKENS = 64;

export async function testProviderConnection(
  db: D1Database,
  appSecret: string,
  id: string
): Promise<ProviderTestResult> {
  const row = await firstRow<ProviderRow>(
    db,
    "SELECT * FROM ai_providers WHERE id = ?",
    id
  );
  if (!row) {
    throw new SettingsError(
      "provider_not_found",
      "Provider tidak ditemukan",
      404
    );
  }
  if (!row.api_key_enc) {
    throw new SettingsError(
      "provider_no_key",
      "Provider belum punya API key. Edit provider untuk menambahkan key."
    );
  }

  const budget = await getBudgetStatus(db);
  if (budget.level === "blocked") {
    throw new SettingsError(
      "budget_exceeded",
      `Budget AI bulan ini sudah habis ($${budget.spentUsd.toFixed(2)} dari $${budget.budgetCapUsd.toFixed(2)}). Naikkan budget di Pengaturan atau tunggu bulan berikutnya.`,
      402
    );
  }

  const apiKey = await decryptSecret(row.api_key_enc, appSecret);
  const sessionId = await getOrCreateSessionId(db);
  const adapter = adapterForProtocol(row.protocol);
  const started = Date.now();

  try {
    const result = await adapter.generate(
      {
        messages: [{ role: "user", content: TEST_PROMPT }],
        sessionId,
        maxTokens: TEST_MAX_TOKENS,
      },
      {
        id: row.id,
        name: row.name,
        protocol: row.protocol,
        baseUrl: row.base_url,
        model: row.model,
        apiKey,
      }
    );
    const latencyMs = Date.now() - started;
    const recorded = await recordUsage(db, {
      purpose: "test",
      providerId: row.id,
      model: row.model,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      estimated: result.estimated,
      priceIn: row.price_in,
      priceOut: row.price_out,
    });
    const budgetAfter = await getBudgetStatus(db);
    return {
      ok: true,
      latencyMs,
      reply: result.text.trim().slice(0, 200),
      usage: {
        tokensIn: result.tokensIn,
        tokensOut: result.tokensOut,
        estimated: result.estimated,
      },
      costMicros: recorded.costMicros,
      budget: {
        spentUsd: budgetAfter.spentUsd,
        budgetCapUsd: budgetAfter.budgetCapUsd,
        percent: budgetAfter.percent,
        level: budgetAfter.level,
      },
    };
  } catch (error) {
    if (error instanceof AdapterError) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: {
          code: error.code,
          message: error.message,
          status: error.status,
        },
      };
    }
    throw error;
  }
}
