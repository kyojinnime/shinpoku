import type { BudgetLevel } from "./usage";

export interface IntegrationBudgetDto {
  budgetCapUsd: number;
  level: BudgetLevel;
  monthKey: string;
  percent: number;
  spentUsd: number;
}

export interface IntegrationConceptDto {
  id: string;
  masteryCriteria: string[];
  position: number;
  status: string;
  title: string;
  why: string;
}

export interface IntegrationConceptSummaryDto {
  id: string;
  position: number;
  status: string;
  title: string;
}

export interface IntegrationContextDto {
  appUrl: string;
  budget: IntegrationBudgetDto;
  concepts: IntegrationConceptSummaryDto[];
  currentConcept: IntegrationConceptDto | null;
  dueReviews: number;
  goal: {
    daysPerWeek: number;
    id: string;
    level: string;
    minutesPerDay: number;
    outcome: string;
    status: string;
    title: string;
  } | null;
  lastCompletedSession: {
    completedAt: string | null;
    localDate: string;
  } | null;
  progress: { mastered: number; total: number };
  roadmap: {
    id: string;
    summary: string;
    version: number;
  } | null;
}

export interface IntegrationTodayDto {
  appUrl: string;
  budget: IntegrationBudgetDto;
  concept: {
    id: string;
    masteryCriteria: string[];
    title: string;
    why: string;
  } | null;
  dueReviews: number;
  goalTitle: string | null;
  link: string;
  localDate: string;
  progress: { mastered: number; total: number };
  sessionStatus: "active" | "completed" | "none";
  teachBackPrompt: string | null;
}
