import type {
  UsageByPurpose,
  UsagePurpose,
  UsageRecentItem,
  UsageSummary,
  UsageTotals,
} from "../../shared/usage";
import { allRows, firstRow, newId, nowIso, runQuery } from "../db";
import { computeCostMicros, getBudgetStatus, microsToUsd } from "./budget";

export interface RecordUsageInput {
  createdAt?: string;
  estimated: boolean;
  model: string;
  priceIn: number;
  priceOut: number;
  providerId: string | null;
  purpose: UsagePurpose;
  tokensIn: number;
  tokensOut: number;
}

export interface RecordedUsage {
  costMicros: number;
  createdAt: string;
  estimated: boolean;
  id: string;
  model: string;
  purpose: UsagePurpose;
  tokensIn: number;
  tokensOut: number;
}

export async function recordUsage(
  db: D1Database,
  input: RecordUsageInput
): Promise<RecordedUsage> {
  const id = newId();
  const createdAt = input.createdAt ?? nowIso();
  const costMicros = computeCostMicros(
    input.tokensIn,
    input.tokensOut,
    input.priceIn,
    input.priceOut
  );
  await runQuery(
    db,
    "INSERT INTO usage_records (id, purpose, provider_id, model, tokens_in, tokens_out, cost_micros, estimated, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    input.purpose,
    input.providerId,
    input.model,
    Math.max(0, Math.round(input.tokensIn)),
    Math.max(0, Math.round(input.tokensOut)),
    costMicros,
    input.estimated ? 1 : 0,
    createdAt
  );
  return {
    id,
    purpose: input.purpose,
    model: input.model,
    tokensIn: Math.max(0, Math.round(input.tokensIn)),
    tokensOut: Math.max(0, Math.round(input.tokensOut)),
    costMicros,
    estimated: input.estimated,
    createdAt,
  };
}

interface TotalsRow {
  calls: number;
  cost: number | null;
  tokens_in: number | null;
  tokens_out: number | null;
}

function toTotals(row: TotalsRow | null): UsageTotals {
  const costMicros = Number(row?.cost ?? 0);
  return {
    calls: Number(row?.calls ?? 0),
    tokensIn: Number(row?.tokens_in ?? 0),
    tokensOut: Number(row?.tokens_out ?? 0),
    costMicros,
    costUsd: microsToUsd(costMicros),
  };
}

interface PurposeRow extends TotalsRow {
  purpose: UsagePurpose;
}

interface RecentRow {
  cost_micros: number;
  created_at: string;
  estimated: number;
  id: string;
  model: string;
  purpose: UsagePurpose;
  tokens_in: number;
  tokens_out: number;
}

export async function getUsageSummary(
  db: D1Database,
  now: Date = new Date()
): Promise<UsageSummary> {
  const budget = await getBudgetStatus(db, now);
  const range = [budget.monthStart, budget.monthEnd];

  const totalsRow = await firstRow<TotalsRow>(
    db,
    "SELECT COUNT(*) AS calls, COALESCE(SUM(cost_micros), 0) AS cost, COALESCE(SUM(tokens_in), 0) AS tokens_in, COALESCE(SUM(tokens_out), 0) AS tokens_out FROM usage_records WHERE created_at >= ? AND created_at < ?",
    ...range
  );

  const purposeRows = await allRows<PurposeRow>(
    db,
    "SELECT purpose, COUNT(*) AS calls, COALESCE(SUM(cost_micros), 0) AS cost, COALESCE(SUM(tokens_in), 0) AS tokens_in, COALESCE(SUM(tokens_out), 0) AS tokens_out FROM usage_records WHERE created_at >= ? AND created_at < ? GROUP BY purpose ORDER BY purpose ASC",
    ...range
  );

  const recentRows = await allRows<RecentRow>(
    db,
    "SELECT id, purpose, model, tokens_in, tokens_out, cost_micros, estimated, created_at FROM usage_records ORDER BY created_at DESC, id DESC LIMIT 10"
  );

  const byPurpose: UsageByPurpose[] = purposeRows.map((row) => ({
    purpose: row.purpose,
    ...toTotals(row),
  }));

  const recent: UsageRecentItem[] = recentRows.map((row) => ({
    id: row.id,
    purpose: row.purpose,
    model: row.model,
    tokensIn: row.tokens_in,
    tokensOut: row.tokens_out,
    costMicros: row.cost_micros,
    costUsd: microsToUsd(row.cost_micros),
    estimated: row.estimated === 1,
    createdAt: row.created_at,
  }));

  return {
    budget: {
      budgetCapUsd: budget.budgetCapUsd,
      spentMicros: budget.spentMicros,
      spentUsd: budget.spentUsd,
      percent: budget.percent,
      level: budget.level,
    },
    monthKey: budget.monthKey,
    monthStart: budget.monthStart,
    monthEnd: budget.monthEnd,
    totals: toTotals(totalsRow),
    byPurpose,
    recent,
  };
}
