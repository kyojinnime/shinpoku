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

export interface IntegrationGoalDto {
  daysPerWeek: number;
  id: string;
  level: string;
  minutesPerDay: number;
  outcome: string;
  status: string;
  title: string;
}

export interface IntegrationContextRoadmapDto {
  concepts: IntegrationConceptSummaryDto[];
  currentConcept: IntegrationConceptDto | null;
  dueReviews: number;
  goal: IntegrationGoalDto;
  lastCompletedSession: {
    completedAt: string | null;
    localDate: string;
  } | null;
  progress: { mastered: number; total: number };
  roadmap: {
    id: string;
    summary: string;
    version: number;
  };
  selected: boolean;
}

export interface IntegrationContextDto {
  appUrl: string;
  budget: IntegrationBudgetDto;
  concepts: IntegrationConceptSummaryDto[];
  currentConcept: IntegrationConceptDto | null;
  dueReviews: number;
  goal: IntegrationGoalDto | null;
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
  roadmaps: IntegrationContextRoadmapDto[];
  selectedRoadmapId: string | null;
}

export interface IntegrationTodayRoadmapDto {
  concept: {
    id: string;
    masteryCriteria: string[];
    title: string;
    why: string;
  } | null;
  dueReviews: number;
  goalTitle: string;
  link: string;
  progress: { mastered: number; total: number };
  roadmapId: string;
  selected: boolean;
  sessionStatus: "active" | "completed" | "none";
  teachBackPrompt: string | null;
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
  roadmaps: IntegrationTodayRoadmapDto[];
  sessionStatus: "active" | "completed" | "none";
  teachBackPrompt: string | null;
}
