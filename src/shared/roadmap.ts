export type GoalLevel = "pemula" | "pernah_belajar" | "paham_dasar";

export type ConceptStatus = "locked" | "available" | "learning" | "mastered";

export type GoalStatus = "active" | "archived";

export type FinishedReason = "completed" | "manual";

export interface GoalInput {
  daysPerWeek?: number;
  level: GoalLevel;
  minutesPerDay?: number;
  outcome: string;
}

export interface GoalDto {
  createdAt: string;
  daysPerWeek: number;
  id: string;
  level: GoalLevel;
  minutesPerDay: number;
  outcome: string;
  status: GoalStatus;
  title: string;
}

export type SourceKind = "article" | "video";

export interface ConceptSourceDto {
  fetchedAt: string | null;
  kind: SourceKind;
  publisher: string;
  quote: string;
  title: string;
  url: string;
}

export interface PrerequisiteDto {
  id: string;
  title: string;
}

export interface ConceptDto {
  id: string;
  masteryCriteria: string[];
  objective: string;
  position: number;
  prerequisites: PrerequisiteDto[];
  sources: ConceptSourceDto[];
  status: ConceptStatus;
  title: string;
  why: string;
}

export interface RoadmapSummaryDto {
  approvedAt: string | null;
  createdAt: string;
  finishedReason: FinishedReason | null;
  goalId: string;
  id: string;
  status: string;
  summary: string;
  version: number;
}

export interface RoadmapDto extends RoadmapSummaryDto {
  concepts: ConceptDto[];
  goal: GoalDto;
}

export interface RoadmapListItemDto {
  goal: GoalDto;
  progress: { mastered: number; total: number };
  roadmap: RoadmapSummaryDto;
}

export interface RoadmapListDto {
  active: RoadmapListItemDto[];
  finished: RoadmapListItemDto[];
  selectedRoadmapId: string | null;
}

export interface CreateGoalResult {
  goal: GoalDto;
  researchSources: number;
  roadmap: RoadmapDto;
  warning: string | null;
}
