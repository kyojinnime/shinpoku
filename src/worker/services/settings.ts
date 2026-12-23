import type {
  ProviderInput,
  PublicProvider,
  SettingsDto,
  SettingsUpdateInput,
} from "../../shared/settings";
import { allRows, firstRow, newId, nowIso, runQuery } from "../db";
import { decryptSecret, encryptSecret, maskSecret } from "../lib/crypto";
import { isValidTimezone } from "../lib/schemas";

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

interface SettingRow {
  key: string;
  value: string;
}

export class SettingsError extends Error {
  readonly code: string;
  readonly status: 400 | 402 | 404;

  constructor(
    code: string,
    message: string,
    status: 400 | 402 | 404 = 400,
    options?: { cause?: unknown }
  ) {
    super(message, options);
    this.name = "SettingsError";
    this.code = code;
    this.status = status;
  }
}

async function readSettingsMap(
  db: D1Database
): Promise<Record<string, string>> {
  const rows = await allRows<SettingRow>(db, "SELECT key, value FROM settings");
  const map: Record<string, string> = {};
  for (const row of rows) {
    map[row.key] = row.value;
  }
  return map;
}

async function writeSetting(
  db: D1Database,
  key: string,
  value: string
): Promise<void> {
  await runQuery(
    db,
    "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    key,
    value,
    nowIso()
  );
}

async function deleteSetting(db: D1Database, key: string): Promise<void> {
  await runQuery(db, "DELETE FROM settings WHERE key = ?", key);
}

async function safeMask(
  encrypted: string | null,
  appSecret: string
): Promise<string> {
  if (!encrypted) {
    return "";
  }
  try {
    return maskSecret(await decryptSecret(encrypted, appSecret));
  } catch {
    return "••••";
  }
}

function toPublicProvider(
  row: ProviderRow,
  keyMasked: string,
  activeProviderId: string | null
): PublicProvider {
  return {
    id: row.id,
    name: row.name,
    protocol: row.protocol,
    baseUrl: row.base_url,
    model: row.model,
    keySet: Boolean(row.api_key_enc),
    keyMasked,
    priceIn: row.price_in,
    priceOut: row.price_out,
    enabled: row.enabled === 1,
    priority: row.priority,
    isActive: row.id === activeProviderId,
  };
}

function findProviderRow(
  db: D1Database,
  id: string
): Promise<ProviderRow | null> {
  return firstRow<ProviderRow>(
    db,
    "SELECT * FROM ai_providers WHERE id = ?",
    id
  );
}

export async function getSettings(
  db: D1Database,
  appSecret: string
): Promise<SettingsDto> {
  const map = await readSettingsMap(db);
  const budgetRaw = map.budget_cap_usd;
  const budget = budgetRaw ? Number.parseFloat(budgetRaw) : 5;
  const tavilyEnc = map.tavily_key_enc || null;
  return {
    activeProviderId: map.active_provider_id || null,
    budgetCapUsd: Number.isFinite(budget) ? budget : 5,
    timezone: map.timezone || "Asia/Jakarta",
    tavilyKeySet: Boolean(tavilyEnc),
    tavilyKeyMasked: await safeMask(tavilyEnc, appSecret),
  };
}

export async function updateSettings(
  db: D1Database,
  appSecret: string,
  input: SettingsUpdateInput
): Promise<SettingsDto> {
  if (input.activeProviderId !== undefined) {
    if (input.activeProviderId === null) {
      await deleteSetting(db, "active_provider_id");
    } else {
      const provider = await findProviderRow(db, input.activeProviderId);
      if (!provider) {
        throw new SettingsError(
          "provider_not_found",
          "Provider yang dipilih tidak ditemukan"
        );
      }
      await writeSetting(db, "active_provider_id", input.activeProviderId);
    }
  }

  if (input.budgetCapUsd !== undefined) {
    await writeSetting(db, "budget_cap_usd", String(input.budgetCapUsd));
  }

  if (input.timezone !== undefined) {
    if (!isValidTimezone(input.timezone)) {
      throw new SettingsError(
        "invalid_timezone",
        "Zona waktu tidak dikenali (contoh: Asia/Jakarta)"
      );
    }
    await writeSetting(db, "timezone", input.timezone);
  }

  if (input.tavilyKey) {
    const encrypted = await encryptSecret(input.tavilyKey, appSecret);
    await writeSetting(db, "tavily_key_enc", encrypted);
  }

  return getSettings(db, appSecret);
}

export async function listProviders(
  db: D1Database,
  appSecret: string
): Promise<PublicProvider[]> {
  const map = await readSettingsMap(db);
  const activeProviderId = map.active_provider_id || null;
  const rows = await allRows<ProviderRow>(
    db,
    "SELECT * FROM ai_providers ORDER BY priority DESC, created_at ASC"
  );
  return Promise.all(
    rows.map(async (row) =>
      toPublicProvider(
        row,
        await safeMask(row.api_key_enc, appSecret),
        activeProviderId
      )
    )
  );
}

export async function createProvider(
  db: D1Database,
  appSecret: string,
  input: ProviderInput
): Promise<PublicProvider> {
  const id = newId();
  const now = nowIso();
  const encrypted = input.apiKey
    ? await encryptSecret(input.apiKey, appSecret)
    : null;
  await runQuery(
    db,
    "INSERT INTO ai_providers (id, name, protocol, base_url, model, api_key_enc, price_in, price_out, enabled, priority, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    input.name,
    input.protocol,
    input.baseUrl,
    input.model,
    encrypted,
    input.priceIn ?? 0,
    input.priceOut ?? 0,
    input.enabled === false ? 0 : 1,
    input.priority ?? 0,
    now,
    now
  );

  const map = await readSettingsMap(db);
  if (!map.active_provider_id) {
    await writeSetting(db, "active_provider_id", id);
  }

  const row = await findProviderRow(db, id);
  if (!row) {
    throw new SettingsError("provider_not_found", "Provider gagal dibuat", 404);
  }
  const activeProviderId = map.active_provider_id || id;
  return toPublicProvider(
    row,
    await safeMask(row.api_key_enc, appSecret),
    activeProviderId
  );
}

export async function updateProvider(
  db: D1Database,
  appSecret: string,
  id: string,
  input: ProviderInput
): Promise<PublicProvider> {
  const existing = await findProviderRow(db, id);
  if (!existing) {
    throw new SettingsError(
      "provider_not_found",
      "Provider tidak ditemukan",
      404
    );
  }
  const encrypted = input.apiKey
    ? await encryptSecret(input.apiKey, appSecret)
    : existing.api_key_enc;
  await runQuery(
    db,
    "UPDATE ai_providers SET name = ?, protocol = ?, base_url = ?, model = ?, api_key_enc = ?, price_in = ?, price_out = ?, enabled = ?, priority = ?, updated_at = ? WHERE id = ?",
    input.name,
    input.protocol,
    input.baseUrl,
    input.model,
    encrypted,
    input.priceIn ?? existing.price_in,
    input.priceOut ?? existing.price_out,
    Number(input.enabled ?? existing.enabled === 1),
    input.priority ?? existing.priority,
    nowIso(),
    id
  );
  const map = await readSettingsMap(db);
  const updated = await findProviderRow(db, id);
  if (!updated) {
    throw new SettingsError(
      "provider_not_found",
      "Provider tidak ditemukan",
      404
    );
  }
  return toPublicProvider(
    updated,
    await safeMask(updated.api_key_enc, appSecret),
    map.active_provider_id || null
  );
}

export async function deleteProvider(
  db: D1Database,
  id: string
): Promise<void> {
  const existing = await findProviderRow(db, id);
  if (!existing) {
    throw new SettingsError(
      "provider_not_found",
      "Provider tidak ditemukan",
      404
    );
  }
  await runQuery(db, "DELETE FROM ai_providers WHERE id = ?", id);
  const map = await readSettingsMap(db);
  if (map.active_provider_id === id) {
    await deleteSetting(db, "active_provider_id");
  }
}

export async function activateProvider(
  db: D1Database,
  appSecret: string,
  id: string
): Promise<PublicProvider> {
  const existing = await findProviderRow(db, id);
  if (!existing) {
    throw new SettingsError(
      "provider_not_found",
      "Provider tidak ditemukan",
      404
    );
  }
  await writeSetting(db, "active_provider_id", id);
  return toPublicProvider(
    existing,
    await safeMask(existing.api_key_enc, appSecret),
    id
  );
}
