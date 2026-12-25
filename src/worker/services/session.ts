import type {
  ConceptDto,
  ConceptSourceDto,
  RoadmapDto,
} from "../../shared/roadmap";
import type {
  AnswerResultDto,
  ApplicationTaskDto,
  GradingFeedbackDto,
  QuickCheckResultDto,
  ScheduleDto,
  SessionAnswerKind,
  TodayConceptDto,
  TodayLessonDto,
  TodayRecallItemDto,
  TodayResponse,
  TodayRoadmapDto,
} from "../../shared/session";
import { allRows, firstRow, newId, nowIso, runQuery } from "../db";
import type { Env } from "../env";
import type { ReviewKind, ReviewState } from "../lib/review";
import {
  applyReviewResult,
  computeDueDate,
  interleaveDueItems,
  pickNextConcept,
  reviewKindForInterval,
} from "../lib/review";
import { getTimezone, toLocalDateString } from "./budget";
import type { GradeResult } from "./grading";
import { gradeAnswer } from "./grading";
import {
  ensureConceptLesson,
  generateRecapAndTask,
  getConceptLessonRow,
  lessonToDto,
  parseStoredLessonForReview,
  reviewContentForKind,
  selectConceptSources,
} from "./lesson";
import {
  buildApplicationGradingMessages,
  buildReviewGradingMessages,
  buildTeachBackGradingMessages,
} from "./prompts";
import {
  completeRoadmapIfAllMastered,
  getActiveRoadmapById,
  getConceptSources,
  getSelectedRoadmap,
  getSelectedRoadmapId,
  listActiveRoadmaps,
  toRoadmapSummaryDto,
} from "./roadmap";

export class SessionError extends Error {
  readonly code: string;
  readonly status: 400 | 404 | 409;

  constructor(code: string, message: string, status: 400 | 404 | 409 = 400) {
    super(message);
    this.name = "SessionError";
    this.code = code;
    this.status = status;
  }
}

const MAX_CONCEPT_ATTEMPTS = 2;

interface SessionRow {
  completed_at: string | null;
  concept_id: string | null;
  content: string;
  created_at: string;
  goal_id: string;
  id: string;
  local_date: string;
  status: "active" | "completed" | "skipped";
}

interface SessionAnswerRow {
  answer: string;
  created_at: string;
  feedback: string;
  feedback_detail: string;
  id: string;
  kind: SessionAnswerKind;
  passed: number | null;
  review_item_id: string | null;
  score: number | null;
  session_id: string;
}

interface ReviewItemRow {
  concept_id: string;
  concept_title: string;
  due_at: string;
  id: string;
  interval_days: number;
  kind: ReviewKind;
  lapses: number;
  last_result: string | null;
  last_score: number | null;
  prompt: string;
  reference_answer: string;
  reps: number;
  rubric: string;
}

interface ConceptStateRow {
  lesson_variant: number;
  teach_back_passed: number;
}

interface SessionContent {
  applicationTask: ApplicationTaskDto | null;
  dueReviewItemIds: string[];
  lessonUpgradeTried: boolean;
  newConceptId: string | null;
  recap: string | null;
  teachBackPassedSession: boolean;
  teachBackPrompt: string | null;
}

interface TodayContext {
  content: SessionContent;
  roadmap: RoadmapDto;
  session: SessionRow;
  today: string;
}

const EMPTY_CONTENT: SessionContent = {
  applicationTask: null,
  dueReviewItemIds: [],
  lessonUpgradeTried: false,
  newConceptId: null,
  recap: null,
  teachBackPassedSession: false,
  teachBackPrompt: null,
};

function parseApplicationTask(value: unknown): ApplicationTaskDto | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (
    typeof record.prompt !== "string" ||
    typeof record.referenceAnswer !== "string" ||
    !Array.isArray(record.rubric)
  ) {
    return null;
  }
  const rubric = record.rubric.filter(
    (item): item is string => typeof item === "string"
  );
  if (rubric.length === 0) {
    return null;
  }
  return {
    prompt: record.prompt,
    rubric,
    referenceAnswer: record.referenceAnswer,
  };
}

function parseSessionContent(raw: string): SessionContent {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return EMPTY_CONTENT;
    }
    const record = parsed as Record<string, unknown>;
    const dueIds = Array.isArray(record.dueReviewItemIds)
      ? record.dueReviewItemIds.filter(
          (item): item is string => typeof item === "string"
        )
      : [];
    return {
      dueReviewItemIds: dueIds,
      newConceptId:
        typeof record.newConceptId === "string" ? record.newConceptId : null,
      teachBackPrompt:
        typeof record.teachBackPrompt === "string"
          ? record.teachBackPrompt
          : null,
      teachBackPassedSession: record.teachBackPassedSession === true,
      recap: typeof record.recap === "string" ? record.recap : null,
      applicationTask: parseApplicationTask(record.applicationTask),
      lessonUpgradeTried: record.lessonUpgradeTried === true,
    };
  } catch {
    return EMPTY_CONTENT;
  }
}

async function saveSessionContent(
  db: D1Database,
  sessionId: string,
  content: SessionContent
): Promise<void> {
  await runQuery(
    db,
    "UPDATE sessions SET content = ? WHERE id = ?",
    JSON.stringify(content),
    sessionId
  );
}

function buildTeachBackPrompt(concept: ConceptDto): string {
  const criteria = concept.masteryCriteria
    .map((item, index) => `${index + 1}. ${item}`)
    .join(" ");
  return `Jelaskan "${concept.title}" dengan kata-katamu sendiri, lalu berikan satu contoh nyata. Pastikan jawabanmu memenuhi kriteria: ${criteria}`;
}

function findSession(
  db: D1Database,
  goalId: string,
  today: string
): Promise<SessionRow | null> {
  return firstRow<SessionRow>(
    db,
    "SELECT * FROM sessions WHERE goal_id = ? AND local_date = ?",
    goalId,
    today
  );
}

async function ensureTodaySession(
  env: Pick<Env, "APP_SECRET" | "DB">,
  roadmap: RoadmapDto,
  today: string
): Promise<SessionRow> {
  const existing = await findSession(env.DB, roadmap.goalId, today);
  if (existing) {
    return existing;
  }

  const dueRows = await allRows<ReviewItemRow>(
    env.DB,
    "SELECT ri.*, c.title AS concept_title FROM review_items ri JOIN concepts c ON c.id = ri.concept_id WHERE c.roadmap_id = ? AND ri.due_at <= ? ORDER BY ri.due_at ASC, c.position ASC",
    roadmap.id,
    today
  );
  const interleaved = interleaveDueItems(dueRows, today);
  const next = pickNextConcept(
    roadmap.concepts.map((item) => ({
      id: item.id,
      position: item.position,
      status: item.status,
      prerequisites: item.prerequisites.map((prerequisite) => ({
        id: prerequisite.id,
      })),
    }))
  );
  const concept = next
    ? (roadmap.concepts.find((item) => item.id === next.id) ?? null)
    : null;

  const content: SessionContent = {
    ...EMPTY_CONTENT,
    dueReviewItemIds: interleaved.map((item) => item.id),
    newConceptId: concept?.id ?? null,
    teachBackPrompt: concept ? buildTeachBackPrompt(concept) : null,
  };
  const now = nowIso();
  const isEmpty = content.dueReviewItemIds.length === 0 && !concept;
  const sessionId = newId();

  const insert = await runQuery(
    env.DB,
    "INSERT OR IGNORE INTO sessions (id, goal_id, local_date, status, concept_id, content, completed_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    sessionId,
    roadmap.goalId,
    today,
    isEmpty ? "completed" : "active",
    concept?.id ?? null,
    JSON.stringify(content),
    isEmpty ? now : null,
    now
  );

  if (insert.meta.changes === 0) {
    const raced = await findSession(env.DB, roadmap.goalId, today);
    if (raced) {
      return raced;
    }
  }

  if (concept && concept.status === "available") {
    await runQuery(
      env.DB,
      "UPDATE concepts SET status = 'learning' WHERE id = ? AND status = 'available'",
      concept.id
    );
  }

  return {
    id: sessionId,
    goal_id: roadmap.goalId,
    local_date: today,
    status: isEmpty ? "completed" : "active",
    concept_id: concept?.id ?? null,
    content: JSON.stringify(content),
    completed_at: isEmpty ? now : null,
    created_at: now,
  };
}

async function loadTodayContext(
  env: Pick<Env, "APP_SECRET" | "DB">,
  roadmapId?: string
): Promise<TodayContext> {
  const roadmap = roadmapId
    ? await getActiveRoadmapById(env.DB, roadmapId)
    : await getSelectedRoadmap(env.DB);
  if (!roadmap) {
    throw new SessionError(
      "roadmap_not_found",
      roadmapId
        ? "Roadmap aktif tidak ditemukan."
        : "Belum ada goal atau roadmap. Buat goal pertamamu dulu.",
      404
    );
  }
  const timezone = await getTimezone(env.DB);
  const today = toLocalDateString(new Date(), timezone);
  const session = await ensureTodaySession(env, roadmap, today);
  const freshRoadmap =
    (await getActiveRoadmapById(env.DB, roadmap.id)) ?? roadmap;
  return {
    roadmap: freshRoadmap,
    today,
    session,
    content: parseSessionContent(session.content),
  };
}

async function loadReviewItemsByIds(
  db: D1Database,
  ids: string[]
): Promise<ReviewItemRow[]> {
  if (ids.length === 0) {
    return [];
  }
  const placeholders = ids.map(() => "?").join(", ");
  const rows = await allRows<ReviewItemRow>(
    db,
    `SELECT ri.*, c.title AS concept_title FROM review_items ri JOIN concepts c ON c.id = ri.concept_id WHERE ri.id IN (${placeholders})`,
    ...ids
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids
    .map((id) => byId.get(id))
    .filter((row): row is ReviewItemRow => row !== undefined);
}

function toTodayConcept(concept: ConceptDto): TodayConceptDto {
  return {
    id: concept.id,
    title: concept.title,
    objective: concept.objective,
    why: concept.why,
    masteryCriteria: concept.masteryCriteria,
    prerequisites: concept.prerequisites.map((item) => item.title),
    sources: concept.sources,
    status: concept.status,
  };
}

async function buildTodayRoadmapResponse(
  db: D1Database,
  roadmap: RoadmapDto,
  session: SessionRow
): Promise<TodayRoadmapDto> {
  const mastered = roadmap.concepts.filter(
    (concept) => concept.status === "mastered"
  ).length;
  const content = parseSessionContent(session.content);
  const base = {
    goal: roadmap.goal,
    progress: { mastered, total: roadmap.concepts.length },
    roadmap: toRoadmapSummaryDto(roadmap),
  };

  if (session.status !== "active") {
    return {
      ...base,
      session: {
        id: session.id,
        localDate: session.local_date,
        status: "completed",
        concept: null,
        conceptStage: null,
        recall: [],
        teachBackPrompt: null,
        completedAt: session.completed_at,
      },
    };
  }

  const answeredReview = await allRows<{ review_item_id: string | null }>(
    db,
    "SELECT DISTINCT review_item_id FROM session_answers WHERE session_id = ? AND review_item_id IS NOT NULL",
    session.id
  );
  const answeredIds = new Set(
    answeredReview
      .map((row) => row.review_item_id)
      .filter((id): id is string => id !== null)
  );
  const reviewItems = await loadReviewItemsByIds(db, content.dueReviewItemIds);
  const recall: TodayRecallItemDto[] = reviewItems
    .filter((item) => !answeredIds.has(item.id))
    .map((item) => ({
      reviewItemId: item.id,
      conceptId: item.concept_id,
      conceptTitle: item.concept_title,
      prompt: item.prompt,
      kind: item.kind,
      intervalDays: item.interval_days,
    }));
  const conceptRow = content.newConceptId
    ? roadmap.concepts.find((item) => item.id === content.newConceptId)
    : undefined;
  let conceptStage: TodayRoadmapDto["session"]["conceptStage"] = null;
  if (conceptRow) {
    const state = await loadConceptState(db, conceptRow.id);
    if (state.teach_back_passed === 1) {
      conceptStage = content.teachBackPassedSession
        ? "application"
        : "application_only";
    } else {
      conceptStage = "lesson";
    }
  }

  return {
    ...base,
    session: {
      id: session.id,
      localDate: session.local_date,
      status: "active",
      concept: conceptRow ? toTodayConcept(conceptRow) : null,
      conceptStage,
      recall,
      teachBackPrompt: content.teachBackPrompt,
      completedAt: null,
    },
  };
}

export async function getToday(
  env: Pick<Env, "APP_SECRET" | "DB">
): Promise<TodayResponse> {
  const timezone = await getTimezone(env.DB);
  const today = toLocalDateString(new Date(), timezone);
  const roadmaps = await listActiveRoadmaps(env.DB);
  if (roadmaps.length === 0) {
    throw new SessionError(
      "roadmap_not_found",
      "Belum ada goal atau roadmap. Buat goal pertamamu dulu.",
      404
    );
  }
  const sessions = new Map<string, SessionRow>();
  for (const roadmap of roadmaps) {
    // biome-ignore lint/performance/noAwaitInLoops: sesi tiap roadmap disiapkan berurutan agar tulis D1 tidak saling balapan
    sessions.set(roadmap.goalId, await ensureTodaySession(env, roadmap, today));
  }
  const freshRoadmaps = await listActiveRoadmaps(env.DB);
  const items: TodayRoadmapDto[] = [];
  for (const roadmap of freshRoadmaps) {
    const session = sessions.get(roadmap.goalId);
    if (session) {
      // biome-ignore lint/performance/noAwaitInLoops: butuh status Concept terbaru setelah sesi disiapkan
      items.push(await buildTodayRoadmapResponse(env.DB, roadmap, session));
    }
  }
  return { localDate: today, roadmaps: items };
}

async function requireActiveSession(
  env: Pick<Env, "APP_SECRET" | "DB">,
  roadmapId?: string
): Promise<TodayContext> {
  const context = await loadTodayContext(env, roadmapId);
  if (context.session.status !== "active") {
    throw new SessionError(
      "session_completed",
      "Sesi hari ini sudah selesai.",
      409
    );
  }
  return context;
}

function requireConcept(context: TodayContext): ConceptDto {
  const concept = context.content.newConceptId
    ? context.roadmap.concepts.find(
        (item) => item.id === context.content.newConceptId
      )
    : undefined;
  if (!concept) {
    throw new SessionError(
      "no_concept",
      "Sesi hari ini tidak punya konsep baru.",
      400
    );
  }
  return concept;
}

async function loadConceptState(
  db: D1Database,
  conceptId: string
): Promise<ConceptStateRow> {
  const row = await firstRow<ConceptStateRow>(
    db,
    "SELECT teach_back_passed, lesson_variant FROM concepts WHERE id = ?",
    conceptId
  );
  return {
    teach_back_passed: Number(row?.teach_back_passed ?? 0),
    lesson_variant: Number(row?.lesson_variant ?? 0),
  };
}

async function hasReviewAnswer(
  db: D1Database,
  sessionId: string,
  reviewItemId: string
): Promise<boolean> {
  const row = await firstRow<{ id: string }>(
    db,
    "SELECT id FROM session_answers WHERE session_id = ? AND review_item_id = ?",
    sessionId,
    reviewItemId
  );
  return row !== null;
}

async function countAttempts(
  db: D1Database,
  sessionId: string,
  kind: "teach_back" | "application"
): Promise<number> {
  const row = await firstRow<{ total: number }>(
    db,
    "SELECT COUNT(*) AS total FROM session_answers WHERE session_id = ? AND kind = ? AND review_item_id IS NULL",
    sessionId,
    kind
  );
  return Number(row?.total ?? 0);
}

function getPendingAttempt(
  db: D1Database,
  sessionId: string,
  kind: "teach_back" | "application"
): Promise<SessionAnswerRow | null> {
  return firstRow<SessionAnswerRow>(
    db,
    "SELECT * FROM session_answers WHERE session_id = ? AND kind = ? AND review_item_id IS NULL AND score IS NULL AND passed IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 1",
    sessionId,
    kind
  );
}

async function latestAttemptFeedback(
  db: D1Database,
  sessionId: string,
  kind: "teach_back" | "application"
): Promise<string | null> {
  const row = await firstRow<{ feedback: string; feedback_detail: string }>(
    db,
    "SELECT feedback, feedback_detail FROM session_answers WHERE session_id = ? AND kind = ? AND review_item_id IS NULL AND passed = 0 ORDER BY created_at DESC, rowid DESC LIMIT 1",
    sessionId,
    kind
  );
  if (!row) {
    return null;
  }
  if (row.feedback_detail) {
    try {
      const parsed = JSON.parse(
        row.feedback_detail
      ) as Partial<GradingFeedbackDto>;
      const parts = [parsed.whatWrong, parsed.nextStep].filter(
        (part): part is string => typeof part === "string" && part.length > 0
      );
      if (parts.length > 0) {
        return parts.join(" ");
      }
    } catch {
      // pakai feedback teks biasa
    }
  }
  return row.feedback || null;
}

async function latestConceptApplicationFeedback(
  db: D1Database,
  conceptId: string
): Promise<string | null> {
  const row = await firstRow<{ feedback: string; feedback_detail: string }>(
    db,
    "SELECT sa.feedback, sa.feedback_detail FROM session_answers sa JOIN sessions s ON s.id = sa.session_id WHERE s.concept_id = ? AND sa.kind = 'application' AND sa.review_item_id IS NULL AND sa.passed = 0 ORDER BY sa.created_at DESC, sa.rowid DESC LIMIT 1",
    conceptId
  );
  if (!row) {
    return null;
  }
  if (row.feedback_detail) {
    try {
      const parsed = JSON.parse(
        row.feedback_detail
      ) as Partial<GradingFeedbackDto>;
      const parts = [parsed.whatWrong, parsed.nextStep].filter(
        (part): part is string => typeof part === "string" && part.length > 0
      );
      if (parts.length > 0) {
        return parts.join(" ");
      }
    } catch {
      // pakai feedback teks biasa
    }
  }
  return row.feedback || null;
}

function toFeedbackDto(grade: GradeResult): GradingFeedbackDto {
  return {
    whatRight: grade.whatRight,
    whatWrong: grade.whatWrong,
    explanation: grade.explanation,
    referenceAnswer: grade.referenceAnswer,
    nextStep: grade.nextStep,
  };
}

async function feedbackSources(
  db: D1Database,
  conceptId: string
): Promise<ConceptSourceDto[]> {
  return selectConceptSources(await getConceptSources(db, conceptId));
}

function feedbackDetailJson(grade: GradeResult | null): string {
  return grade ? JSON.stringify(toFeedbackDto(grade)) : "";
}

function buildAttemptAnswerStatement(
  db: D1Database,
  input: {
    answerId?: string;
    answerText: string;
    feedbackText: string;
    grade: GradeResult | null;
    kind: "teach_back" | "application";
    now: string;
    passed: boolean;
    score: number | null;
    sessionId: string;
  }
): { answerId: string; statement: D1PreparedStatement } {
  const answerId = input.answerId ?? newId();
  const detail = feedbackDetailJson(input.grade);
  if (input.answerId) {
    return {
      answerId,
      statement: db
        .prepare(
          "UPDATE session_answers SET feedback = ?, feedback_detail = ?, passed = ?, score = ? WHERE id = ?"
        )
        .bind(
          input.feedbackText,
          detail,
          input.passed ? 1 : 0,
          input.score,
          answerId
        ),
    };
  }
  return {
    answerId,
    statement: db
      .prepare(
        "INSERT INTO session_answers (id, session_id, review_item_id, kind, answer, feedback, feedback_detail, score, passed, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)"
      )
      .bind(
        answerId,
        input.sessionId,
        input.kind,
        input.answerText,
        input.feedbackText,
        detail,
        input.score,
        input.passed ? 1 : 0,
        input.now
      ),
  };
}

async function insertPendingAnswer(
  db: D1Database,
  input: {
    answer: string;
    kind: SessionAnswerKind;
    reviewItemId: string | null;
    sessionId: string;
  }
): Promise<string> {
  const answerId = newId();
  await runQuery(
    db,
    "INSERT INTO session_answers (id, session_id, review_item_id, kind, answer, feedback, feedback_detail, score, passed, created_at) VALUES (?, ?, ?, ?, ?, '', '', NULL, NULL, ?)",
    answerId,
    input.sessionId,
    input.reviewItemId,
    input.kind,
    input.answer,
    nowIso()
  );
  return answerId;
}

function reviewRubric(item: ReviewItemRow): string[] {
  const rubric: string[] = [];
  if (item.rubric.trim()) {
    rubric.push(item.rubric.trim());
  } else {
    rubric.push(
      `Jawaban harus menjelaskan "${item.concept_title}" dengan tepat dan cukup lengkap.`
    );
  }
  if (item.reference_answer.trim()) {
    rubric.push(`Jawaban acuan: ${item.reference_answer.trim()}`);
  }
  return rubric;
}

async function completeSessionIfReviewsDone(
  db: D1Database,
  context: TodayContext,
  now: string
): Promise<boolean> {
  if (context.content.newConceptId) {
    return false;
  }
  const answered = await firstRow<{ total: number }>(
    db,
    "SELECT COUNT(DISTINCT review_item_id) AS total FROM session_answers WHERE session_id = ? AND review_item_id IS NOT NULL",
    context.session.id
  );
  if (Number(answered?.total ?? 0) < context.content.dueReviewItemIds.length) {
    return false;
  }
  await runQuery(
    db,
    "UPDATE sessions SET status = 'completed', completed_at = ? WHERE id = ?",
    now,
    context.session.id
  );
  return true;
}

async function conceptLessonContent(db: D1Database, conceptId: string) {
  const row = await getConceptLessonRow(db, conceptId);
  return row ? parseStoredLessonForReview(row.content) : null;
}

interface FinalizeReviewInput {
  answerId?: string;
  answerText: string;
  grade: GradeResult | null;
  passed: boolean;
  score: number | null;
  selfChecked: boolean;
}

async function finalizeReviewAnswer(
  env: Pick<Env, "APP_SECRET" | "DB">,
  context: TodayContext,
  item: ReviewItemRow,
  input: FinalizeReviewInput
): Promise<AnswerResultDto> {
  const state: ReviewState = applyReviewResult(
    {
      intervalDays: item.interval_days,
      reps: item.reps,
      lapses: item.lapses,
    },
    input.passed,
    input.score
  );
  const dueAt = computeDueDate(context.today, state.intervalDays);
  const nextKind = reviewKindForInterval(state.intervalDays);
  const lesson = await conceptLessonContent(env.DB, item.concept_id);
  const contentForNextKind = reviewContentForKind(nextKind, lesson, {
    prompt: item.prompt,
    rubric: item.rubric,
    referenceAnswer: item.reference_answer,
  });
  const now = nowIso();
  const answerId = input.answerId ?? newId();
  const feedbackText =
    input.grade?.explanation ??
    (input.selfChecked ? "Dinilai lewat self-check oleh pemilik." : "");
  const statements: D1PreparedStatement[] = [];

  if (input.answerId) {
    statements.push(
      env.DB.prepare(
        "UPDATE session_answers SET feedback = ?, feedback_detail = ?, passed = ?, score = ? WHERE id = ?"
      ).bind(
        feedbackText,
        feedbackDetailJson(input.grade),
        input.passed ? 1 : 0,
        input.score,
        answerId
      )
    );
  } else {
    statements.push(
      env.DB.prepare(
        "INSERT INTO session_answers (id, session_id, review_item_id, kind, answer, feedback, feedback_detail, score, passed, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(
        answerId,
        context.session.id,
        item.id,
        item.kind,
        input.answerText,
        feedbackText,
        feedbackDetailJson(input.grade),
        input.score,
        input.passed ? 1 : 0,
        now
      )
    );
  }
  statements.push(
    env.DB.prepare(
      "UPDATE review_items SET due_at = ?, interval_days = ?, reps = ?, lapses = ?, last_score = ?, last_result = ?, kind = ?, prompt = ?, rubric = ?, reference_answer = ?, updated_at = ? WHERE id = ?"
    ).bind(
      dueAt,
      state.intervalDays,
      state.reps,
      state.lapses,
      input.score,
      state.lastResult,
      nextKind,
      contentForNextKind.prompt,
      contentForNextKind.rubric,
      contentForNextKind.referenceAnswer,
      now,
      item.id
    )
  );
  await env.DB.batch(statements);
  const sessionCompleted = await completeSessionIfReviewsDone(
    env.DB,
    context,
    now
  );
  return {
    status: input.selfChecked ? "self_checked" : "graded",
    answerId,
    kind: item.kind,
    score: input.score,
    passed: input.passed,
    feedback: feedbackText || null,
    feedbackDetail: input.grade ? toFeedbackDto(input.grade) : null,
    referenceAnswer: input.grade?.referenceAnswer ?? item.reference_answer,
    schedule: { intervalDays: state.intervalDays, dueAt },
    sessionCompleted,
    retryAllowed: false,
    sources: await feedbackSources(env.DB, item.concept_id),
  };
}

async function submitReviewAnswer(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: { answer: string; reviewItemId: string; roadmapId?: string }
): Promise<AnswerResultDto> {
  const context = await requireActiveSession(env, input.roadmapId);
  if (!context.content.dueReviewItemIds.includes(input.reviewItemId)) {
    throw new SessionError(
      "invalid_review_item",
      "Item review tidak termasuk sesi hari ini.",
      400
    );
  }
  if (await hasReviewAnswer(env.DB, context.session.id, input.reviewItemId)) {
    throw new SessionError(
      "already_answered",
      "Item review ini sudah dijawab di sesi hari ini.",
      409
    );
  }
  const item = await firstRow<ReviewItemRow>(
    env.DB,
    "SELECT ri.*, c.title AS concept_title FROM review_items ri JOIN concepts c ON c.id = ri.concept_id WHERE ri.id = ?",
    input.reviewItemId
  );
  if (!item) {
    throw new SessionError(
      "invalid_review_item",
      "Item review tidak ditemukan.",
      400
    );
  }

  let grade: GradeResult | null = null;
  try {
    grade = await gradeAnswer(
      env,
      buildReviewGradingMessages({
        conceptTitle: item.concept_title,
        kind: item.kind,
        prompt: item.prompt,
        rubric: item.rubric,
        referenceAnswer: item.reference_answer,
        answer: input.answer,
      })
    );
  } catch {
    grade = null;
  }

  if (!grade) {
    const answerId = await insertPendingAnswer(env.DB, {
      sessionId: context.session.id,
      reviewItemId: item.id,
      kind: item.kind,
      answer: input.answer,
    });
    return {
      status: "needs_self_check",
      answerId,
      kind: item.kind,
      score: null,
      passed: null,
      feedback: null,
      feedbackDetail: null,
      sessionCompleted: false,
      reason:
        "AI belum bisa menilai jawaban ini. Gunakan rubrik untuk menilai sendiri.",
      rubric: reviewRubric(item),
      sources: await feedbackSources(env.DB, item.concept_id),
    };
  }

  return finalizeReviewAnswer(env, context, item, {
    answerText: input.answer,
    grade,
    passed: grade.passed,
    score: grade.score,
    selfChecked: false,
  });
}

async function unlockEligibleConcepts(
  db: D1Database,
  roadmapId: string
): Promise<void> {
  await runQuery(
    db,
    "UPDATE concepts SET status = 'available' WHERE roadmap_id = ? AND status = 'locked' AND NOT EXISTS (SELECT 1 FROM concept_prerequisites cp JOIN concepts p ON p.id = cp.prerequisite_id WHERE cp.concept_id = concepts.id AND p.status <> 'mastered')",
    roadmapId
  );
}

async function ensureLessonForSession(
  env: Pick<Env, "APP_SECRET" | "DB">,
  context: TodayContext
) {
  const concept = requireConcept(context);
  const content = parseSessionContent(context.session.content);
  const state = await loadConceptState(env.DB, concept.id);
  const ensured = await ensureConceptLesson(env, concept, {
    allowUpgrade: !content.lessonUpgradeTried,
    variant: state.lesson_variant,
  });
  let changed = false;
  if (!content.lessonUpgradeTried) {
    content.lessonUpgradeTried = true;
    changed = true;
  }
  if (content.teachBackPrompt !== ensured.content.teach_back_prompt) {
    content.teachBackPrompt = ensured.content.teach_back_prompt;
    changed = true;
  }
  if (changed) {
    await saveSessionContent(env.DB, context.session.id, content);
    context.content = content;
  }
  return { concept, content, ensured, state };
}

async function ensureApplicationOnlyContent(
  env: Pick<Env, "APP_SECRET" | "DB">,
  context: TodayContext,
  concept: ConceptDto,
  content: SessionContent,
  ensured: Awaited<ReturnType<typeof ensureLessonForSession>>["ensured"],
  state: ConceptStateRow
): Promise<SessionContent> {
  if (
    state.teach_back_passed !== 1 ||
    content.teachBackPassedSession ||
    (content.recap && content.applicationTask)
  ) {
    return content;
  }
  const previousFeedback = await latestConceptApplicationFeedback(
    env.DB,
    concept.id
  );
  const generated = await generateRecapAndTask(
    env,
    concept,
    ensured.content,
    previousFeedback
  );
  content.recap = generated.recap;
  content.applicationTask = generated.applicationTask;
  await saveSessionContent(env.DB, context.session.id, content);
  context.content = content;
  return content;
}

export async function getTodayLesson(
  env: Pick<Env, "APP_SECRET" | "DB">,
  roadmapId?: string
): Promise<TodayLessonDto> {
  const context = await requireActiveSession(env, roadmapId);
  const loaded = await ensureLessonForSession(env, context);
  const { concept, content: initialContent, ensured, state } = loaded;
  let content = initialContent;
  const lesson = lessonToDto(ensured.content, concept, ensured.isFallback);

  if (state.teach_back_passed === 1 && !content.teachBackPassedSession) {
    content = await ensureApplicationOnlyContent(
      env,
      context,
      concept,
      content,
      ensured,
      state
    );
    return {
      mode: "application_only",
      lesson,
      recap: content.recap ?? "",
      applicationTask: content.applicationTask ?? lesson.applicationTask,
    };
  }

  return {
    mode: "full",
    lesson,
    recap: null,
    applicationTask: content.applicationTask ?? lesson.applicationTask,
  };
}

export async function submitQuickCheck(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: { optionIndex: number; questionIndex: number; roadmapId?: string }
): Promise<QuickCheckResultDto> {
  const context = await requireActiveSession(env, input.roadmapId);
  const loaded = await ensureLessonForSession(env, context);
  if (loaded.state.teach_back_passed === 1) {
    throw new SessionError(
      "quick_check_unavailable",
      "Tahap quick check sudah terlewati.",
      409
    );
  }
  const question = loaded.ensured.content.quick_check[input.questionIndex];
  if (!question) {
    throw new SessionError(
      "invalid_question",
      "Soal quick check tidak ditemukan.",
      400
    );
  }
  if (input.optionIndex < 0 || input.optionIndex >= question.options.length) {
    throw new SessionError(
      "invalid_option",
      "Pilihan jawaban tidak valid.",
      400
    );
  }
  return {
    correct: input.optionIndex === question.correct_index,
    correctIndex: question.correct_index,
    explanation: question.explanation,
  };
}

interface FinalizeTeachBackInput {
  answerId?: string;
  answerText: string;
  attemptsUsed: number;
  grade: GradeResult | null;
  passed: boolean;
  score: number | null;
  selfChecked: boolean;
}

async function finalizeTeachBackAnswer(
  env: Pick<Env, "APP_SECRET" | "DB">,
  context: TodayContext,
  concept: ConceptDto,
  content: SessionContent,
  input: FinalizeTeachBackInput
): Promise<AnswerResultDto> {
  const now = nowIso();
  const answerId = input.answerId ?? newId();
  const feedbackText =
    input.grade?.explanation ??
    (input.selfChecked ? "Dinilai lewat self-check oleh pemilik." : "");
  const statements: D1PreparedStatement[] = [];

  if (input.answerId) {
    statements.push(
      env.DB.prepare(
        "UPDATE session_answers SET feedback = ?, feedback_detail = ?, passed = ?, score = ? WHERE id = ?"
      ).bind(
        feedbackText,
        feedbackDetailJson(input.grade),
        input.passed ? 1 : 0,
        input.score,
        answerId
      )
    );
  } else {
    statements.push(
      env.DB.prepare(
        "INSERT INTO session_answers (id, session_id, review_item_id, kind, answer, feedback, feedback_detail, score, passed, created_at) VALUES (?, ?, NULL, 'teach_back', ?, ?, ?, ?, ?, ?)"
      ).bind(
        answerId,
        context.session.id,
        input.answerText,
        feedbackText,
        feedbackDetailJson(input.grade),
        input.score,
        input.passed ? 1 : 0,
        now
      )
    );
  }

  if (input.passed) {
    content.teachBackPassedSession = true;
    content.applicationTask = null;
    statements.push(
      env.DB.prepare(
        "UPDATE concepts SET teach_back_passed = 1, status = 'learning' WHERE id = ?"
      ).bind(concept.id),
      env.DB.prepare("UPDATE sessions SET content = ? WHERE id = ?").bind(
        JSON.stringify(content),
        context.session.id
      )
    );
  } else if (input.attemptsUsed >= MAX_CONCEPT_ATTEMPTS) {
    statements.push(
      env.DB.prepare(
        "UPDATE concepts SET status = 'learning', teach_back_passed = 0, lesson_variant = lesson_variant + 1 WHERE id = ?"
      ).bind(concept.id),
      env.DB.prepare(
        "UPDATE concept_lessons SET needs_regeneration = 1, updated_at = ? WHERE concept_id = ?"
      ).bind(now, concept.id),
      env.DB.prepare(
        "UPDATE sessions SET status = 'completed', completed_at = ? WHERE id = ?"
      ).bind(now, context.session.id)
    );
  } else {
    statements.push(
      env.DB.prepare(
        "UPDATE concepts SET status = 'learning', teach_back_passed = 0 WHERE id = ?"
      ).bind(concept.id)
    );
  }
  await env.DB.batch(statements);

  const finalFail = !input.passed && input.attemptsUsed >= MAX_CONCEPT_ATTEMPTS;
  const retryAllowed =
    !input.passed && input.attemptsUsed < MAX_CONCEPT_ATTEMPTS;
  return {
    status: input.selfChecked ? "self_checked" : "graded",
    answerId,
    kind: "teach_back",
    score: input.score,
    passed: input.passed,
    feedback: feedbackText || null,
    feedbackDetail: input.grade ? toFeedbackDto(input.grade) : null,
    referenceAnswer:
      input.grade?.referenceAnswer ??
      (concept.masteryCriteria.join("; ") || null),
    conceptStatus: "learning",
    schedule: null,
    sessionCompleted: input.passed ? false : finalFail,
    retryAllowed,
    attemptsUsed: input.attemptsUsed,
    maxAttempts: MAX_CONCEPT_ATTEMPTS,
    sources: await feedbackSources(env.DB, concept.id),
  };
}

async function submitTeachBackAnswer(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: { answer: string; roadmapId?: string }
): Promise<AnswerResultDto> {
  const context = await requireActiveSession(env, input.roadmapId);
  const loaded = await ensureLessonForSession(env, context);
  const { concept, content, ensured, state } = loaded;
  if (state.teach_back_passed === 1) {
    throw new SessionError(
      "teach_back_passed",
      "Teach-back untuk konsep ini sudah lulus. Lanjut ke tugas aplikasi.",
      409
    );
  }
  if (await getPendingAttempt(env.DB, context.session.id, "teach_back")) {
    throw new SessionError(
      "pending_self_check",
      "Masih ada jawaban teach-back yang menunggu self-check.",
      409
    );
  }
  const attempts = await countAttempts(
    env.DB,
    context.session.id,
    "teach_back"
  );
  if (attempts >= MAX_CONCEPT_ATTEMPTS) {
    throw new SessionError(
      "attempts_exhausted",
      "Kesempatan teach-back untuk sesi ini sudah habis.",
      409
    );
  }
  const attemptNumber = attempts + 1;
  const previousFeedback = await latestAttemptFeedback(
    env.DB,
    context.session.id,
    "teach_back"
  );
  const prompt =
    ensured.content.teach_back_prompt ||
    content.teachBackPrompt ||
    buildTeachBackPrompt(concept);
  const criteria =
    concept.masteryCriteria.length > 0
      ? concept.masteryCriteria
      : ensured.content.teach_back_rubric;

  let grade: GradeResult | null = null;
  try {
    grade = await gradeAnswer(
      env,
      buildTeachBackGradingMessages({
        conceptTitle: concept.title,
        why: concept.why,
        masteryCriteria: criteria,
        prompt,
        answer: input.answer,
        attempt: attemptNumber,
        lesson: ensured.content,
        previousFeedback,
      })
    );
  } catch {
    grade = null;
  }

  if (!grade) {
    const answerId = await insertPendingAnswer(env.DB, {
      sessionId: context.session.id,
      reviewItemId: null,
      kind: "teach_back",
      answer: input.answer,
    });
    return {
      status: "needs_self_check",
      answerId,
      kind: "teach_back",
      score: null,
      passed: null,
      feedback: null,
      feedbackDetail: null,
      sessionCompleted: false,
      retryAllowed: false,
      attemptsUsed: attemptNumber,
      maxAttempts: MAX_CONCEPT_ATTEMPTS,
      reason:
        "AI belum bisa menilai teach-back ini. Gunakan kriteria mastery untuk menilai sendiri.",
      rubric: criteria,
      sources: await feedbackSources(env.DB, concept.id),
    };
  }

  return finalizeTeachBackAnswer(env, context, concept, content, {
    answerText: input.answer,
    attemptsUsed: attemptNumber,
    grade,
    passed: grade.passed,
    score: grade.score,
    selfChecked: false,
  });
}

function loadLessonApplicationTask(lessonTask: {
  prompt: string;
  rubric: string[];
  reference_answer: string;
}): ApplicationTaskDto {
  return {
    prompt: lessonTask.prompt,
    rubric: lessonTask.rubric,
    referenceAnswer: lessonTask.reference_answer,
  };
}

interface FinalizeApplicationInput {
  answerId?: string;
  answerText: string;
  attemptsUsed: number;
  grade: GradeResult | null;
  passed: boolean;
  score: number | null;
  selfChecked: boolean;
}

async function finalizeApplicationAnswer(
  env: Pick<Env, "APP_SECRET" | "DB">,
  context: TodayContext,
  concept: ConceptDto,
  input: FinalizeApplicationInput,
  lessonContent: Awaited<
    ReturnType<typeof ensureLessonForSession>
  >["ensured"]["content"]
): Promise<AnswerResultDto> {
  const now = nowIso();
  const feedbackText =
    input.grade?.explanation ??
    (input.selfChecked ? "Dinilai lewat self-check oleh pemilik." : "");
  const attempt = buildAttemptAnswerStatement(env.DB, {
    answerId: input.answerId,
    answerText: input.answerText,
    feedbackText,
    grade: input.grade,
    kind: "application",
    now,
    passed: input.passed,
    score: input.score,
    sessionId: context.session.id,
  });
  const { answerId, statement } = attempt;
  const statements: D1PreparedStatement[] = [statement];

  let schedule: ScheduleDto | null = null;
  if (input.passed) {
    const completesRoadmap =
      context.roadmap.concepts.length > 0 &&
      context.roadmap.concepts.every(
        (item) => item.id === concept.id || item.status === "mastered"
      );
    const dueAt = computeDueDate(context.today, 1);
    schedule = { intervalDays: 1, dueAt };
    const reviewContent = reviewContentForKind("recall", lessonContent, {
      prompt: buildTeachBackPrompt(concept),
      rubric: concept.masteryCriteria.join("; "),
      referenceAnswer: "",
    });
    statements.push(
      env.DB.prepare(
        "UPDATE concepts SET status = 'mastered', teach_back_passed = 1 WHERE id = ?"
      ).bind(concept.id),
      env.DB.prepare(
        "INSERT INTO review_items (id, concept_id, prompt, rubric, reference_answer, due_at, interval_days, reps, lapses, last_score, last_result, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, NULL, NULL, 'recall', ?, ?)"
      ).bind(
        newId(),
        concept.id,
        reviewContent.prompt,
        reviewContent.rubric,
        reviewContent.referenceAnswer,
        dueAt,
        now,
        now
      ),
      env.DB.prepare(
        "UPDATE sessions SET status = 'completed', completed_at = ? WHERE id = ?"
      ).bind(now, context.session.id)
    );
    if (completesRoadmap) {
      statements.push(
        env.DB.prepare(
          "UPDATE roadmaps SET status = 'archived', finished_reason = 'completed' WHERE id = ? AND status = 'active'"
        ).bind(context.roadmap.id),
        env.DB.prepare(
          "UPDATE goals SET status = 'archived', updated_at = ? WHERE id = ? AND status = 'active'"
        ).bind(now, context.roadmap.goalId),
        env.DB.prepare(
          "UPDATE roadmap_proposals SET status = 'rejected', resolved_at = ? WHERE roadmap_id = ? AND status = 'pending'"
        ).bind(now, context.roadmap.id)
      );
    }
    await env.DB.batch(statements);
    await unlockEligibleConcepts(env.DB, context.roadmap.id);
    if (completesRoadmap) {
      await getSelectedRoadmapId(env.DB);
    } else {
      await completeRoadmapIfAllMastered(env.DB, context.roadmap.id);
    }
  } else if (input.attemptsUsed >= MAX_CONCEPT_ATTEMPTS) {
    statements.push(
      env.DB.prepare(
        "UPDATE concepts SET status = 'learning', teach_back_passed = 1 WHERE id = ?"
      ).bind(concept.id),
      env.DB.prepare(
        "UPDATE sessions SET status = 'completed', completed_at = ? WHERE id = ?"
      ).bind(now, context.session.id)
    );
    await env.DB.batch(statements);
  } else {
    statements.push(
      env.DB.prepare(
        "UPDATE concepts SET status = 'learning', teach_back_passed = 1 WHERE id = ?"
      ).bind(concept.id)
    );
    await env.DB.batch(statements);
  }

  const finalFail = !input.passed && input.attemptsUsed >= MAX_CONCEPT_ATTEMPTS;
  return {
    status: input.selfChecked ? "self_checked" : "graded",
    answerId,
    kind: "application",
    score: input.score,
    passed: input.passed,
    feedback: feedbackText || null,
    feedbackDetail: input.grade ? toFeedbackDto(input.grade) : null,
    referenceAnswer:
      input.grade?.referenceAnswer ??
      (lessonContent.application_task.reference_answer || null),
    conceptStatus: input.passed ? "mastered" : "learning",
    schedule,
    sessionCompleted: input.passed || finalFail,
    retryAllowed: !input.passed && input.attemptsUsed < MAX_CONCEPT_ATTEMPTS,
    attemptsUsed: input.attemptsUsed,
    maxAttempts: MAX_CONCEPT_ATTEMPTS,
    sources: await feedbackSources(env.DB, concept.id),
  };
}

async function submitApplicationAnswer(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: { answer: string; roadmapId?: string }
): Promise<AnswerResultDto> {
  const context = await requireActiveSession(env, input.roadmapId);
  const loaded = await ensureLessonForSession(env, context);
  const { concept, content: initialContent, ensured, state } = loaded;
  let content = initialContent;
  if (state.teach_back_passed !== 1) {
    throw new SessionError(
      "teach_back_required",
      "Luluskan teach-back dulu sebelum tugas aplikasi.",
      409
    );
  }
  if (await getPendingAttempt(env.DB, context.session.id, "application")) {
    throw new SessionError(
      "pending_self_check",
      "Masih ada jawaban aplikasi yang menunggu self-check.",
      409
    );
  }
  const attempts = await countAttempts(
    env.DB,
    context.session.id,
    "application"
  );
  if (attempts >= MAX_CONCEPT_ATTEMPTS) {
    throw new SessionError(
      "attempts_exhausted",
      "Kesempatan tugas aplikasi untuk sesi ini sudah habis.",
      409
    );
  }
  content = await ensureApplicationOnlyContent(
    env,
    context,
    concept,
    content,
    ensured,
    state
  );
  const task =
    content.applicationTask ??
    loadLessonApplicationTask(ensured.content.application_task);
  const attemptNumber = attempts + 1;
  const previousFeedback = await latestAttemptFeedback(
    env.DB,
    context.session.id,
    "application"
  );
  const criteria =
    concept.masteryCriteria.length > 0
      ? concept.masteryCriteria
      : ensured.content.teach_back_rubric;

  let grade: GradeResult | null = null;
  try {
    grade = await gradeAnswer(
      env,
      buildApplicationGradingMessages({
        conceptTitle: concept.title,
        objective: ensured.content.objective,
        masteryCriteria: criteria,
        prompt: task.prompt,
        rubric: task.rubric,
        referenceAnswer: task.referenceAnswer,
        answer: input.answer,
        attempt: attemptNumber,
        previousFeedback,
      })
    );
  } catch {
    grade = null;
  }

  if (!grade) {
    const answerId = await insertPendingAnswer(env.DB, {
      sessionId: context.session.id,
      reviewItemId: null,
      kind: "application",
      answer: input.answer,
    });
    return {
      status: "needs_self_check",
      answerId,
      kind: "application",
      score: null,
      passed: null,
      feedback: null,
      feedbackDetail: null,
      sessionCompleted: false,
      retryAllowed: false,
      attemptsUsed: attemptNumber,
      maxAttempts: MAX_CONCEPT_ATTEMPTS,
      reason:
        "AI belum bisa menilai tugas aplikasi ini. Gunakan rubrik untuk menilai sendiri.",
      rubric: task.rubric,
      sources: await feedbackSources(env.DB, concept.id),
    };
  }

  return finalizeApplicationAnswer(
    env,
    context,
    concept,
    {
      answerText: input.answer,
      attemptsUsed: attemptNumber,
      grade,
      passed: grade.passed,
      score: grade.score,
      selfChecked: false,
    },
    ensured.content
  );
}

async function selfCheckReview(
  env: Pick<Env, "APP_SECRET" | "DB">,
  context: TodayContext,
  answer: SessionAnswerRow,
  passed: boolean
): Promise<AnswerResultDto> {
  const reviewItemId = answer.review_item_id;
  const item = reviewItemId
    ? await firstRow<ReviewItemRow>(
        env.DB,
        "SELECT ri.*, c.title AS concept_title FROM review_items ri JOIN concepts c ON c.id = ri.concept_id WHERE ri.id = ?",
        reviewItemId
      )
    : null;
  if (!item) {
    throw new SessionError(
      "invalid_review_item",
      "Item review untuk jawaban ini tidak ditemukan.",
      400
    );
  }
  return finalizeReviewAnswer(env, context, item, {
    answerId: answer.id,
    answerText: answer.answer,
    grade: null,
    passed,
    score: null,
    selfChecked: true,
  });
}

async function selfCheckTeachBack(
  env: Pick<Env, "APP_SECRET" | "DB">,
  context: TodayContext,
  answer: SessionAnswerRow,
  passed: boolean
): Promise<AnswerResultDto> {
  const loaded = await ensureLessonForSession(env, context);
  const { concept, content } = loaded;
  const attempts = await countAttempts(
    env.DB,
    context.session.id,
    "teach_back"
  );
  return finalizeTeachBackAnswer(env, context, concept, content, {
    answerId: answer.id,
    answerText: answer.answer,
    attemptsUsed: attempts,
    grade: null,
    passed,
    score: null,
    selfChecked: true,
  });
}

async function selfCheckApplication(
  env: Pick<Env, "APP_SECRET" | "DB">,
  context: TodayContext,
  answer: SessionAnswerRow,
  passed: boolean
): Promise<AnswerResultDto> {
  const loaded = await ensureLessonForSession(env, context);
  const { concept, ensured, state } = loaded;
  if (state.teach_back_passed !== 1) {
    throw new SessionError(
      "teach_back_required",
      "Luluskan teach-back dulu sebelum tugas aplikasi.",
      409
    );
  }
  await ensureApplicationOnlyContent(
    env,
    context,
    concept,
    loaded.content,
    ensured,
    state
  );
  const attempts = await countAttempts(
    env.DB,
    context.session.id,
    "application"
  );
  return finalizeApplicationAnswer(
    env,
    context,
    concept,
    {
      answerId: answer.id,
      answerText: answer.answer,
      attemptsUsed: attempts,
      grade: null,
      passed,
      score: null,
      selfChecked: true,
    },
    ensured.content
  );
}

async function submitSelfCheck(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: { answerId: string; passed: boolean; roadmapId?: string }
): Promise<AnswerResultDto> {
  const context = await requireActiveSession(env, input.roadmapId);
  const answer = await firstRow<SessionAnswerRow>(
    env.DB,
    "SELECT * FROM session_answers WHERE id = ? AND session_id = ?",
    input.answerId,
    context.session.id
  );
  if (!answer) {
    throw new SessionError(
      "answer_not_found",
      "Jawaban yang mau dinilai sendiri tidak ditemukan di sesi hari ini.",
      404
    );
  }
  if (answer.score !== null || answer.passed !== null) {
    throw new SessionError("already_graded", "Jawaban ini sudah dinilai.", 409);
  }

  if (answer.kind === "recall" || answer.review_item_id !== null) {
    return selfCheckReview(env, context, answer, input.passed);
  }
  if (answer.kind === "teach_back") {
    return selfCheckTeachBack(env, context, answer, input.passed);
  }
  return selfCheckApplication(env, context, answer, input.passed);
}

export function submitRecall(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: { answer: string; reviewItemId: string; roadmapId?: string }
): Promise<AnswerResultDto> {
  return submitReviewAnswer(env, input);
}

export function submitTeachBack(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: { answer: string; roadmapId?: string }
): Promise<AnswerResultDto> {
  return submitTeachBackAnswer(env, input);
}

export function submitApplication(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: { answer: string; roadmapId?: string }
): Promise<AnswerResultDto> {
  return submitApplicationAnswer(env, input);
}

export function selfCheck(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: { answerId: string; passed: boolean; roadmapId?: string }
): Promise<AnswerResultDto> {
  return submitSelfCheck(env, input);
}
