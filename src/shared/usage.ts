export type UsagePurpose =
  | "roadmap"
  | "lesson"
  | "session"
  | "feedback"
  | "chat"
  | "research"
  | "test"
  | "title";

export type BudgetLevel = "ok" | "warning" | "blocked";

export interface UsageBudgetView {
  budgetCapUsd: number;
  level: BudgetLevel;
  percent: number;
  spentMicros: number;
  spentUsd: number;
}

export interface UsageTotals {
  calls: number;
  costMicros: number;
  costUsd: number;
  tokensIn: number;
  tokensOut: number;
}

export interface UsageByPurpose extends UsageTotals {
  purpose: UsagePurpose;
}

export interface UsageRecentItem {
  costMicros: number;
  costUsd: number;
  createdAt: string;
  estimated: boolean;
  id: string;
  model: string;
  purpose: UsagePurpose;
  tokensIn: number;
  tokensOut: number;
}

export interface UsageSummary {
  budget: UsageBudgetView;
  byPurpose: UsageByPurpose[];
  monthEnd: string;
  monthKey: string;
  monthStart: string;
  recent: UsageRecentItem[];
  totals: UsageTotals;
}
