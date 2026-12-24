export type GoalLevel = "pemula" | "pernah_belajar" | "paham_dasar";

export type ConceptStatus = "locked" | "available" | "learning" | "mastered";

export type GoalStatus = "active" | "archived";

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

export interface RoadmapDto {
  approvedAt: string | null;
  concepts: ConceptDto[];
  createdAt: string;
  goal: GoalDto;
  goalId: string;
  id: string;
  status: string;
  summary: string;
  version: number;
}

export interface CreateGoalResult {
  goal: GoalDto;
  researchSources: number;
  roadmap: RoadmapDto;
  warning: string | null;
}
