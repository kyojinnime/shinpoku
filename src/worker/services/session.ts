import type { ConceptDto, RoadmapDto } from "../../shared/roadmap";
import type {
  AnswerResultDto,
  ScheduleDto,
  SessionAnswerKind,
  TodayConceptDto,
  TodayRecallItemDto,
  TodayResponse,
} from "../../shared/session";
import { allRows, firstRow, newId, nowIso, runQuery } from "../db";
import type { Env } from "../env";
import type { ReviewState } from "../lib/review";
import {
  applyReviewResult,
  computeDueDate,
  interleaveDueItems,
  pickNextConcept,
} from "../lib/review";
import { getTimezone, toLocalDateString } from "./budget";
import { gradeAnswer } from "./grading";
import {
  buildRecallGradingMessages,
  buildTeachBackGradingMessages,
} from "./prompts";
import { getActiveRoadmap } from "./roadmap";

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
  lapses: number;
  last_result: string | null;
  last_score: number | null;
  prompt: string;
  reference_answer: string;
  reps: number;
  rubric: string;
}

interface SessionContent {
  dueReviewItemIds: string[];
  newConceptId: string | null;
  teachBackPrompt: string | null;
}

interface TodayContext {
  content: SessionContent;
  roadmap: RoadmapDto;
  session: SessionRow;
  today: string;
}

const EMPTY_CONTENT: SessionContent = {
  dueReviewItemIds: [],
  newConceptId: null,
  teachBackPrompt: null,
};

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
    };
  } catch {
    return EMPTY_CONTENT;
  }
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
  env: Pick<Env, "APP_SECRET" | "DB">
): Promise<TodayContext> {
  const roadmap = await getActiveRoadmap(env.DB);
  if (!roadmap) {
    throw new SessionError(
      "roadmap_not_found",
      "Belum ada goal atau roadmap. Buat goal pertamamu dulu.",
      404
    );
  }
  const timezone = await getTimezone(env.DB);
  const today = toLocalDateString(new Date(), timezone);
  const session = await ensureTodaySession(env, roadmap, today);
  const freshRoadmap = (await getActiveRoadmap(env.DB)) ?? roadmap;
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
    why: concept.why,
    masteryCriteria: concept.masteryCriteria,
    prerequisites: concept.prerequisites.map((item) => item.title),
    sources: concept.sources,
    status: concept.status,
  };
}

async function buildTodayResponse(
  db: D1Database,
  roadmap: RoadmapDto,
  session: SessionRow
): Promise<TodayResponse> {
  const mastered = roadmap.concepts.filter(
    (concept) => concept.status === "mastered"
  ).length;
  const content = parseSessionContent(session.content);

  if (session.status !== "active") {
    return {
      goal: roadmap.goal,
      localDate: session.local_date,
      progress: { mastered, total: roadmap.concepts.length },
      session: {
        id: session.id,
        localDate: session.local_date,
        status: "completed",
        concept: null,
        recall: [],
        teachBackPrompt: null,
        completedAt: session.completed_at,
      },
    };
  }

  const answeredRecall = await allRows<{ review_item_id: string | null }>(
    db,
    "SELECT review_item_id FROM session_answers WHERE session_id = ? AND kind = 'recall'",
    session.id
  );
  const answeredIds = new Set(
    answeredRecall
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
      intervalDays: item.interval_days,
    }));
  const conceptRow = content.newConceptId
    ? roadmap.concepts.find((item) => item.id === content.newConceptId)
    : undefined;

  return {
    goal: roadmap.goal,
    localDate: session.local_date,
    progress: { mastered, total: roadmap.concepts.length },
    session: {
      id: session.id,
      localDate: session.local_date,
      status: "active",
      concept: conceptRow ? toTodayConcept(conceptRow) : null,
      recall,
      teachBackPrompt: content.teachBackPrompt,
      completedAt: null,
    },
  };
}

export async function getToday(
  env: Pick<Env, "APP_SECRET" | "DB">
): Promise<TodayResponse> {
  const context = await loadTodayContext(env);
  return buildTodayResponse(env.DB, context.roadmap, context.session);
}

async function requireActiveSession(
  env: Pick<Env, "APP_SECRET" | "DB">
): Promise<TodayContext> {
  const context = await loadTodayContext(env);
  if (context.session.status !== "active") {
    throw new SessionError(
      "session_completed",
      "Sesi hari ini sudah selesai.",
      409
    );
  }
  return context;
}

async function hasAnswer(
  db: D1Database,
  sessionId: string,
  kind: SessionAnswerKind,
  reviewItemId?: string
): Promise<boolean> {
  const row = reviewItemId
    ? await firstRow<{ id: string }>(
        db,
        "SELECT id FROM session_answers WHERE session_id = ? AND kind = ? AND review_item_id = ?",
        sessionId,
        kind,
        reviewItemId
      )
    : await firstRow<{ id: string }>(
        db,
        "SELECT id FROM session_answers WHERE session_id = ? AND kind = ?",
        sessionId,
        kind
      );
  return row !== null;
}

async function countRecallAnswers(
  db: D1Database,
  sessionId: string
): Promise<number> {
  const row = await firstRow<{ total: number }>(
    db,
    "SELECT COUNT(*) AS total FROM session_answers WHERE session_id = ? AND kind = 'recall'",
    sessionId
  );
  return Number(row?.total ?? 0);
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
    "INSERT INTO session_answers (id, session_id, review_item_id, kind, answer, feedback, score, passed, created_at) VALUES (?, ?, ?, ?, ?, '', NULL, NULL, ?)",
    answerId,
    input.sessionId,
    input.reviewItemId,
    input.kind,
    input.answer,
    nowIso()
  );
  return answerId;
}

function recallRubric(item: ReviewItemRow): string[] {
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

async function completeSessionIfRecallsDone(
  db: D1Database,
  context: TodayContext,
  now: string
): Promise<boolean> {
  if (context.content.newConceptId) {
    return false;
  }
  const answered = await countRecallAnswers(db, context.session.id);
  if (answered < context.content.dueReviewItemIds.length) {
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

async function submitRecallAnswer(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: { answer: string; reviewItemId: string }
): Promise<AnswerResultDto> {
  const context = await requireActiveSession(env);
  if (!context.content.dueReviewItemIds.includes(input.reviewItemId)) {
    throw new SessionError(
      "invalid_review_item",
      "Item review tidak termasuk sesi hari ini.",
      400
    );
  }
  if (
    await hasAnswer(env.DB, context.session.id, "recall", input.reviewItemId)
  ) {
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

  let grade: Awaited<ReturnType<typeof gradeAnswer>> | null = null;
  try {
    grade = await gradeAnswer(
      env,
      buildRecallGradingMessages({
        conceptTitle: item.concept_title,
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
      kind: "recall",
      answer: input.answer,
    });
    return {
      status: "needs_self_check",
      answerId,
      kind: "recall",
      score: null,
      passed: null,
      feedback: null,
      sessionCompleted: false,
      reason:
        "AI belum bisa menilai jawaban ini. Gunakan rubrik untuk menilai sendiri.",
      rubric: recallRubric(item),
    };
  }

  const state: ReviewState = applyReviewResult(
    {
      intervalDays: item.interval_days,
      reps: item.reps,
      lapses: item.lapses,
    },
    grade.passed,
    grade.score
  );
  const dueAt = computeDueDate(context.today, state.intervalDays);
  const answerId = newId();
  const now = nowIso();
  await runQuery(
    env.DB,
    "INSERT INTO session_answers (id, session_id, review_item_id, kind, answer, feedback, score, passed, created_at) VALUES (?, ?, ?, 'recall', ?, ?, ?, ?, ?)",
    answerId,
    context.session.id,
    item.id,
    input.answer,
    grade.feedback,
    grade.score,
    grade.passed ? 1 : 0,
    now
  );
  await runQuery(
    env.DB,
    "UPDATE review_items SET due_at = ?, interval_days = ?, reps = ?, lapses = ?, last_score = ?, last_result = ?, updated_at = ? WHERE id = ?",
    dueAt,
    state.intervalDays,
    state.reps,
    state.lapses,
    grade.score,
    state.lastResult,
    now,
    item.id
  );
  const sessionCompleted = await completeSessionIfRecallsDone(
    env.DB,
    context,
    now
  );
  return {
    status: "graded",
    answerId,
    kind: "recall",
    score: grade.score,
    passed: grade.passed,
    feedback: grade.feedback,
    referenceAnswer: grade.referenceAnswer,
    schedule: { intervalDays: state.intervalDays, dueAt },
    sessionCompleted,
  };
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

interface FinalizeTeachBackInput {
  answerId?: string;
  answerText: string;
  concept: ConceptDto;
  context: TodayContext;
  feedback: string;
  passed: boolean;
  referenceAnswer: string;
  score: number | null;
}

async function finalizeTeachBack(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: FinalizeTeachBackInput
): Promise<AnswerResultDto> {
  const { context, concept, passed, score } = input;
  const now = nowIso();
  const answerId = input.answerId ?? newId();
  const statements: D1PreparedStatement[] = [];

  if (input.answerId) {
    statements.push(
      env.DB.prepare(
        "UPDATE session_answers SET feedback = ?, passed = ?, score = ? WHERE id = ?"
      ).bind(input.feedback, passed ? 1 : 0, score, answerId)
    );
  } else {
    statements.push(
      env.DB.prepare(
        "INSERT INTO session_answers (id, session_id, review_item_id, kind, answer, feedback, score, passed, created_at) VALUES (?, ?, NULL, 'teach_back', ?, ?, ?, ?, ?)"
      ).bind(
        answerId,
        context.session.id,
        input.answerText,
        input.feedback,
        score,
        passed ? 1 : 0,
        now
      )
    );
  }

  let schedule: ScheduleDto | null = null;
  if (passed) {
    const dueAt = computeDueDate(context.today, 1);
    schedule = { intervalDays: 1, dueAt };
    statements.push(
      env.DB.prepare(
        "UPDATE concepts SET status = 'mastered' WHERE id = ?"
      ).bind(concept.id)
    );
    statements.push(
      env.DB.prepare(
        "INSERT INTO review_items (id, concept_id, prompt, rubric, reference_answer, due_at, interval_days, reps, lapses, last_score, last_result, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1, 0, ?, 'pass', ?, ?)"
      ).bind(
        newId(),
        concept.id,
        `Jelaskan inti "${concept.title}" dengan kata sendiri dan sebutkan kapan kamu memakainya.`,
        concept.masteryCriteria.join("; "),
        input.referenceAnswer,
        dueAt,
        score,
        now,
        now
      )
    );
  } else {
    statements.push(
      env.DB.prepare(
        "UPDATE concepts SET status = 'learning' WHERE id = ?"
      ).bind(concept.id)
    );
  }
  statements.push(
    env.DB.prepare(
      "UPDATE sessions SET status = 'completed', completed_at = ? WHERE id = ?"
    ).bind(now, context.session.id)
  );
  await env.DB.batch(statements);
  if (passed) {
    await unlockEligibleConcepts(env.DB, context.roadmap.id);
  }
  return {
    status: "graded",
    answerId,
    kind: "teach_back",
    score,
    passed,
    feedback: input.feedback,
    referenceAnswer: input.referenceAnswer,
    conceptStatus: passed ? "mastered" : "learning",
    schedule,
    sessionCompleted: true,
  };
}

function teachBackConcept(context: TodayContext): ConceptDto {
  const concept = context.content.newConceptId
    ? context.roadmap.concepts.find(
        (item) => item.id === context.content.newConceptId
      )
    : undefined;
  if (!concept) {
    throw new SessionError(
      "no_concept",
      "Sesi hari ini tidak punya konsep baru untuk teach-back.",
      400
    );
  }
  return concept;
}

async function submitTeachBackAnswer(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: { answer: string }
): Promise<AnswerResultDto> {
  const context = await requireActiveSession(env);
  const concept = teachBackConcept(context);
  if (await hasAnswer(env.DB, context.session.id, "teach_back")) {
    throw new SessionError(
      "already_answered",
      "Teach-back sesi hari ini sudah dijawab.",
      409
    );
  }

  let grade: Awaited<ReturnType<typeof gradeAnswer>> | null = null;
  try {
    grade = await gradeAnswer(
      env,
      buildTeachBackGradingMessages({
        conceptTitle: concept.title,
        why: concept.why,
        masteryCriteria: concept.masteryCriteria,
        prompt:
          context.content.teachBackPrompt ?? buildTeachBackPrompt(concept),
        answer: input.answer,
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
      sessionCompleted: false,
      reason:
        "AI belum bisa menilai teach-back ini. Gunakan kriteria mastery untuk menilai sendiri.",
      rubric:
        concept.masteryCriteria.length > 0
          ? concept.masteryCriteria
          : [
              `Jelaskan "${concept.title}" dengan kata sendiri dan beri contoh nyata.`,
            ],
    };
  }

  return finalizeTeachBack(env, {
    answerText: input.answer,
    concept,
    context,
    feedback: grade.feedback,
    passed: grade.passed,
    referenceAnswer: grade.referenceAnswer,
    score: grade.score,
  });
}

async function submitSelfCheck(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: { answerId: string; passed: boolean }
): Promise<AnswerResultDto> {
  const context = await requireActiveSession(env);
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

  if (answer.kind === "recall") {
    return selfCheckRecall(env, context, answer, input.passed);
  }
  return selfCheckTeachBack(env, context, answer, input.passed);
}

async function selfCheckRecall(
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
  const state = applyReviewResult(
    { intervalDays: item.interval_days, reps: item.reps, lapses: item.lapses },
    passed,
    null
  );
  const dueAt = computeDueDate(context.today, state.intervalDays);
  const now = nowIso();
  await runQuery(
    env.DB,
    "UPDATE session_answers SET feedback = ?, passed = ? WHERE id = ?",
    "Dinilai lewat self-check oleh pemilik.",
    passed ? 1 : 0,
    answer.id
  );
  await runQuery(
    env.DB,
    "UPDATE review_items SET due_at = ?, interval_days = ?, reps = ?, lapses = ?, last_score = NULL, last_result = ?, updated_at = ? WHERE id = ?",
    dueAt,
    state.intervalDays,
    state.reps,
    state.lapses,
    state.lastResult,
    now,
    item.id
  );
  const sessionCompleted = await completeSessionIfRecallsDone(
    env.DB,
    context,
    now
  );
  return {
    status: "self_checked",
    answerId: answer.id,
    kind: "recall",
    score: null,
    passed,
    feedback: "Dinilai lewat self-check oleh pemilik.",
    referenceAnswer: item.reference_answer,
    schedule: { intervalDays: state.intervalDays, dueAt },
    sessionCompleted,
  };
}

async function selfCheckTeachBack(
  env: Pick<Env, "APP_SECRET" | "DB">,
  context: TodayContext,
  answer: SessionAnswerRow,
  passed: boolean
): Promise<AnswerResultDto> {
  const concept = teachBackConcept(context);
  const result = await finalizeTeachBack(env, {
    answerId: answer.id,
    answerText: answer.answer,
    concept,
    context,
    feedback: "Dinilai lewat self-check oleh pemilik.",
    passed,
    referenceAnswer: concept.masteryCriteria.join("; "),
    score: null,
  });
  return { ...result, status: "self_checked" };
}

export function submitRecall(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: { answer: string; reviewItemId: string }
): Promise<AnswerResultDto> {
  return submitRecallAnswer(env, input);
}

export function submitTeachBack(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: { answer: string }
): Promise<AnswerResultDto> {
  return submitTeachBackAnswer(env, input);
}

export function selfCheck(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: { answerId: string; passed: boolean }
): Promise<AnswerResultDto> {
  return submitSelfCheck(env, input);
}
