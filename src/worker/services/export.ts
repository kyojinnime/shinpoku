import { allRows, nowIso } from "../db";

const DOMAIN_TABLES = [
  "goals",
  "roadmaps",
  "concepts",
  "concept_lessons",
  "concept_prerequisites",
  "sources",
  "concept_sources",
  "sessions",
  "review_items",
  "session_answers",
  "chat_messages",
  "roadmap_proposals",
  "usage_records",
] as const;

const SAFE_SETTING_KEYS = new Set([
  "timezone",
  "budget_cap_usd",
  "active_provider_id",
  "chat_summary",
  "chat_summary_count",
  "selected_roadmap_id",
]);

export interface ExportPayload {
  exportedAt: string;
  format: "shinpoku-export-v1";
  providers: Record<string, unknown>[];
  settings: Record<string, string>;
  [table: string]: unknown;
}

/**
 * Export seluruh data domain + settings non-secret + provider tanpa api_key_enc.
 * Secret (api_key_enc, tavily_key_enc, APP_SECRET, INTEGRATION_TOKEN) tidak pernah ikut.
 */
export async function buildExport(db: D1Database): Promise<ExportPayload> {
  const tableEntries = await Promise.all(
    DOMAIN_TABLES.map(async (table) => {
      const rows = await allRows<Record<string, unknown>>(
        db,
        `SELECT * FROM ${table} ORDER BY rowid ASC`
      );
      return [table, rows] as const;
    })
  );

  const providers = await allRows<Record<string, unknown>>(
    db,
    "SELECT id, name, protocol, base_url, model, price_in, price_out, enabled, priority, created_at, updated_at FROM ai_providers ORDER BY rowid ASC"
  );
  const settingRows = await allRows<{ key: string; value: string }>(
    db,
    "SELECT key, value FROM settings ORDER BY key ASC"
  );
  const settings: Record<string, string> = {};
  for (const row of settingRows) {
    if (SAFE_SETTING_KEYS.has(row.key)) {
      settings[row.key] = row.value;
    }
  }

  const payload: ExportPayload = {
    exportedAt: nowIso(),
    format: "shinpoku-export-v1",
    providers,
    settings,
  };
  for (const [table, rows] of tableEntries) {
    payload[table] = rows;
  }
  return payload;
}
