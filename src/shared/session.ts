import type { ConceptSourceDto, ConceptStatus, GoalDto } from "./roadmap";

export type SessionAnswerKind = "recall" | "teach_back";

export interface TodayRecallItemDto {
  conceptId: string;
  conceptTitle: string;
  intervalDays: number;
  prompt: string;
  reviewItemId: string;
}

export interface TodayConceptDto {
  id: string;
  masteryCriteria: string[];
  prerequisites: string[];
  sources: ConceptSourceDto[];
  status: ConceptStatus;
  title: string;
  why: string;
}

export interface TodaySessionDto {
  completedAt: string | null;
  concept: TodayConceptDto | null;
  id: string;
  localDate: string;
  recall: TodayRecallItemDto[];
  status: "active" | "completed";
  teachBackPrompt: string | null;
}

export interface TodayResponse {
  goal: GoalDto;
  localDate: string;
  progress: { mastered: number; total: number };
  session: TodaySessionDto;
}

export interface ScheduleDto {
  dueAt: string;
  intervalDays: number;
}

export type AnswerResultStatus = "graded" | "needs_self_check" | "self_checked";

export interface AnswerResultDto {
  answerId: string;
  conceptStatus?: ConceptStatus;
  feedback: string | null;
  kind: SessionAnswerKind;
  passed: boolean | null;
  reason?: string;
  referenceAnswer?: string | null;
  rubric?: string[];
  schedule?: ScheduleDto | null;
  score: number | null;
  sessionCompleted: boolean;
  status: AnswerResultStatus;
}
