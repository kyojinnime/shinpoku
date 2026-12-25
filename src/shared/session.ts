import type {
  ConceptSourceDto,
  ConceptStatus,
  GoalDto,
  RoadmapSummaryDto,
} from "./roadmap";

export type SessionAnswerKind = "recall" | "teach_back" | "application";

export type ReviewKind = "recall" | "application";

export type ConceptStage = "lesson" | "application" | "application_only";

export interface TodayRecallItemDto {
  conceptId: string;
  conceptTitle: string;
  intervalDays: number;
  kind: ReviewKind;
  prompt: string;
  reviewItemId: string;
}

export interface TodayConceptDto {
  id: string;
  masteryCriteria: string[];
  objective: string;
  prerequisites: string[];
  sources: ConceptSourceDto[];
  status: ConceptStatus;
  title: string;
  why: string;
}

export interface TodaySessionDto {
  completedAt: string | null;
  concept: TodayConceptDto | null;
  conceptStage: ConceptStage | null;
  id: string;
  localDate: string;
  recall: TodayRecallItemDto[];
  status: "active" | "completed";
  teachBackPrompt: string | null;
}

export interface TodayRoadmapDto {
  goal: GoalDto;
  progress: { mastered: number; total: number };
  roadmap: RoadmapSummaryDto;
  session: TodaySessionDto;
}

export interface TodayResponse {
  localDate: string;
  roadmaps: TodayRoadmapDto[];
}

export interface ScheduleDto {
  dueAt: string;
  intervalDays: number;
}

export type AnswerResultStatus = "graded" | "needs_self_check" | "self_checked";

export interface GradingFeedbackDto {
  explanation: string;
  nextStep: string;
  referenceAnswer: string;
  whatRight: string;
  whatWrong: string;
}

export interface ApplicationTaskDto {
  prompt: string;
  referenceAnswer: string;
  rubric: string[];
}

export interface WorkedExampleDto {
  code: string;
  output: string;
  steps: string[];
  title: string;
}

export interface CommonMistakeDto {
  correction: string;
  mistake: string;
}

export interface WarmupPredictionDto {
  answer: string;
  prompt: string;
}

export interface QuickCheckQuestionDto {
  options: string[];
  question: string;
}

export interface LessonDto {
  applicationTask: ApplicationTaskDto;
  commonMistakes: CommonMistakeDto[];
  explanation: string;
  isFallback: boolean;
  objective: string;
  quickCheck: QuickCheckQuestionDto[];
  sources: ConceptSourceDto[];
  teachBackPrompt: string;
  teachBackRubric: string[];
  warmupPrediction: WarmupPredictionDto | null;
  workedExample: WorkedExampleDto;
}

export interface TodayLessonDto {
  applicationTask: ApplicationTaskDto;
  lesson: LessonDto;
  mode: "full" | "application_only";
  recap: string | null;
}

export interface QuickCheckResultDto {
  correct: boolean;
  correctIndex: number;
  explanation: string;
}

export interface AnswerResultDto {
  answerId: string;
  attemptsUsed?: number;
  conceptStatus?: ConceptStatus;
  feedback: string | null;
  feedbackDetail?: GradingFeedbackDto | null;
  kind: SessionAnswerKind;
  maxAttempts?: number;
  passed: boolean | null;
  reason?: string;
  referenceAnswer?: string | null;
  retryAllowed?: boolean;
  rubric?: string[];
  schedule?: ScheduleDto | null;
  score: number | null;
  sessionCompleted: boolean;
  sources: ConceptSourceDto[];
  status: AnswerResultStatus;
}
