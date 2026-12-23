import type { BudgetLevel } from "../../shared/usage";
import { allRows, firstRow } from "../db";

export const MICROS_PER_USD = 1_000_000;
export const WARNING_THRESHOLD_PERCENT = 80;

export interface BudgetStatus {
  budgetCapUsd: number;
  capMicros: number;
  level: BudgetLevel;
  monthEnd: string;
  monthKey: string;
  monthStart: string;
  percent: number;
  spentMicros: number;
  spentUsd: number;
}

interface ZonedParts {
  day: number;
  hour: number;
  minute: number;
  month: number;
  second: number;
  year: number;
}

export function usdToMicros(usd: number): number {
  return Math.round(usd * MICROS_PER_USD);
}

export function microsToUsd(micros: number): number {
  return Math.round(micros) / MICROS_PER_USD;
}

/**
 * Harga di Settings dalam USD per 1 juta token.
 * tokens * price = (tokens / 1e6) * price USD = micro-USD.
 */
export function computeCostMicros(
  tokensIn: number,
  tokensOut: number,
  priceIn: number,
  priceOut: number
): number {
  const raw = Math.round(tokensIn * priceIn + tokensOut * priceOut);
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}

export function budgetLevel(
  spentMicros: number,
  capMicros: number
): BudgetLevel {
  if (capMicros <= 0 || spentMicros >= capMicros) {
    return "blocked";
  }
  if (spentMicros * 100 >= capMicros * WARNING_THRESHOLD_PERCENT) {
    return "warning";
  }
  return "ok";
}

export function budgetPercent(spentMicros: number, capMicros: number): number {
  if (capMicros <= 0) {
    return 100;
  }
  const percent = (spentMicros / capMicros) * 100;
  return Math.round(percent * 10) / 10;
}

export function getTimezone(db: D1Database): Promise<string> {
  return firstRow<{ value: string }>(
    db,
    "SELECT value FROM settings WHERE key = 'timezone'"
  ).then((row) => row?.value || "Asia/Jakarta");
}

export function toLocalDateString(date: Date, timeZone: string): string {
  const parts = getZonedParts(date, timeZone);
  const month = String(parts.month).padStart(2, "0");
  const day = String(parts.day).padStart(2, "0");
  return `${parts.year}-${month}-${day}`;
}

export function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const result: ZonedParts = {
    year: 0,
    month: 0,
    day: 0,
    hour: 0,
    minute: 0,
    second: 0,
  };
  for (const part of parts) {
    if (part.type in result) {
      result[part.type as keyof ZonedParts] = Number.parseInt(part.value, 10);
    }
  }
  return result;
}

/** Ubah tengah malam lokal (tanggal tertentu di zona waktu) menjadi instant UTC. */
function zonedMidnightToUtc(
  year: number,
  month: number,
  day: number,
  timeZone: string
): Date {
  const target = Date.UTC(year, month - 1, day, 0, 0, 0);
  let utc = target;
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const parts = getZonedParts(new Date(utc), timeZone);
    const asUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second
    );
    utc = target - asUtc + utc;
  }
  return new Date(utc);
}

export function zonedMonthWindow(
  now: Date,
  timeZone: string
): { endIso: string; monthKey: string; startIso: string } {
  const parts = getZonedParts(now, timeZone);
  const start = zonedMidnightToUtc(parts.year, parts.month, 1, timeZone);
  const nextYear = parts.month === 12 ? parts.year + 1 : parts.year;
  const nextMonth = parts.month === 12 ? 1 : parts.month + 1;
  const end = zonedMidnightToUtc(nextYear, nextMonth, 1, timeZone);
  return {
    monthKey: `${parts.year}-${String(parts.month).padStart(2, "0")}`,
    startIso: start.toISOString(),
    endIso: end.toISOString(),
  };
}

export async function getBudgetStatus(
  db: D1Database,
  now: Date = new Date()
): Promise<BudgetStatus> {
  const settings = await allRows<{ key: string; value: string }>(
    db,
    "SELECT key, value FROM settings WHERE key IN ('timezone', 'budget_cap_usd')"
  );
  const map: Record<string, string> = {};
  for (const row of settings) {
    map[row.key] = row.value;
  }
  const timezone = map.timezone || "Asia/Jakarta";
  const budgetCapUsdRaw = Number.parseFloat(map.budget_cap_usd || "5");
  const budgetCapUsd =
    Number.isFinite(budgetCapUsdRaw) && budgetCapUsdRaw >= 0
      ? budgetCapUsdRaw
      : 5;
  const window = zonedMonthWindow(now, timezone);

  const spentRow = await firstRow<{ spent: number | null }>(
    db,
    "SELECT COALESCE(SUM(cost_micros), 0) AS spent FROM usage_records WHERE created_at >= ? AND created_at < ?",
    window.startIso,
    window.endIso
  );
  const spentMicros = Number(spentRow?.spent ?? 0);
  const capMicros = usdToMicros(budgetCapUsd);

  return {
    budgetCapUsd,
    capMicros,
    spentMicros,
    spentUsd: microsToUsd(spentMicros),
    percent: budgetPercent(spentMicros, capMicros),
    level: budgetLevel(spentMicros, capMicros),
    monthKey: window.monthKey,
    monthStart: window.startIso,
    monthEnd: window.endIso,
  };
}
