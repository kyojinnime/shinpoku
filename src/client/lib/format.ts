import type { ConceptStatus, GoalLevel } from "../../shared/roadmap";
import type { BudgetLevel, UsagePurpose } from "../../shared/usage";

export const GOAL_LEVEL_LABELS: Record<GoalLevel, string> = {
  pemula: "Pemula",
  pernah_belajar: "Pernah belajar",
  paham_dasar: "Paham dasar",
};

export const CONCEPT_STATUS_LABELS: Record<ConceptStatus, string> = {
  locked: "Terkunci",
  available: "Tersedia",
  learning: "Sedang dipelajari",
  mastered: "Dipahami",
};

export function formatDate(iso: string | null): string {
  if (!iso) {
    return "-";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

export const PURPOSE_LABELS: Record<UsagePurpose, string> = {
  roadmap: "Roadmap",
  lesson: "Mini-lesson",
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
