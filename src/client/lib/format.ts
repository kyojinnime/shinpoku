import type { BudgetLevel, UsagePurpose } from "../../shared/usage";

export const PURPOSE_LABELS: Record<UsagePurpose, string> = {
  roadmap: "Roadmap",
  session: "Sesi",
  feedback: "Umpan balik",
  chat: "Chat",
  research: "Riset",
  test: "Tes koneksi",
  title: "Judul goal",
};

export const BUDGET_LEVEL_LABELS: Record<BudgetLevel, string> = {
  ok: "Aman",
  warning: "Peringatan 80%",
  blocked: "Batas tercapai",
};

const TRAILING_ZEROS = /\.?0+$/u;

export function formatUsd(amount: number): string {
  if (amount !== 0 && Math.abs(amount) < 1) {
    const fixed = amount.toFixed(4);
    const trimmed = fixed.replace(TRAILING_ZEROS, "");
    const decimals = trimmed.split(".")[1]?.length ?? 0;
    return decimals < 2 ? `$${amount.toFixed(2)}` : `$${trimmed}`;
  }
  return `$${amount.toFixed(2)}`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("id-ID").format(value);
}
