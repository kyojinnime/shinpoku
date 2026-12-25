import type { ResearchResult, ResearchSource } from "../../shared/research";
import type {
  ConceptDto,
  ConceptSourceDto,
  ConceptStatus,
  CreateGoalResult,
  FinishedReason,
  GoalDto,
  GoalInput,
  GoalLevel,
  GoalStatus,
  PrerequisiteDto,
  RoadmapDto,
  RoadmapListDto,
  RoadmapListItemDto,
  RoadmapSummaryDto,
} from "../../shared/roadmap";
import type { ChatMessage } from "../adapters/types";
import { allRows, firstRow, newId, nowIso, runQuery } from "../db";
import type { Env } from "../env";
import type { RoadmapDraft } from "../lib/roadmap-schema";
import { validateRoadmapDraft } from "../lib/roadmap-schema";
import { AIError, generateAI } from "./ai";
import { buildRoadmapMessages } from "./prompts";
import { researchTopic } from "./research";

const DEFAULT_MINUTES_PER_DAY = 20;
const DEFAULT_DAYS_PER_WEEK = 5;
const ROADMAP_MAX_TOKENS = 4096;
const ROADMAP_TEMPERATURE = 0.3;
const ROADMAP_ATTEMPTS = 2;
const RESEARCH_SEARCHES = 3;
const RESEARCH_PAGES = 3;
export const MAX_ACTIVE_ROADMAPS = 3;
const SELECTED_ROADMAP_KEY = "selected_roadmap_id";
const ACTIVE_ROADMAP_SELECT = `SELECT r.id, r.goal_id, r.version, r.status, r.summary, r.approved_at, r.created_at, r.finished_reason,
  g.title AS goal_title, g.outcome AS goal_outcome, g.level AS goal_level,
  g.minutes_per_day AS goal_minutes_per_day, g.days_per_week AS goal_days_per_week,
  g.status AS goal_status, g.created_at AS goal_created_at
  FROM roadmaps r JOIN goals g ON g.id = r.goal_id`;
const ACTIVE_ROADMAP_ORDER =
  "ORDER BY g.created_at DESC, g.rowid DESC, r.created_at DESC, r.id DESC";

export class RoadmapError extends Error {
  readonly code: string;
  readonly status: 400 | 404 | 409;

  constructor(code: string, message: string, status: 400 | 404 | 409 = 400) {
    super(message);
    this.name = "RoadmapError";
    this.code = code;
    this.status = status;
  }
}

type NormalizedGoalInput = Required<GoalInput>;

interface GoalRow {
  created_at: string;
  days_per_week: number;
  id: string;
  level: GoalLevel;
  minutes_per_day: number;
  outcome: string;
  status: GoalStatus;
  title: string;
}

interface RoadmapRow {
  approved_at: string | null;
  created_at: string;
  finished_reason: string | null;
  goal_id: string;
  id: string;
  status: string;
  summary: string;
  version: number;
}

interface RoadmapJoinRow extends RoadmapRow {
  goal_created_at: string;
  goal_days_per_week: number;
  goal_level: GoalLevel;
  goal_minutes_per_day: number;
  goal_outcome: string;
  goal_status: GoalStatus;
  goal_title: string;
}

interface ConceptRow {
  id: string;
  mastery_criteria: string;
  objective: string;
  position: number;
  status: ConceptStatus;
  title: string;
  why: string;
}

interface PrerequisiteRow {
  concept_id: string;
  prereq_id: string;
  prereq_title: string;
}

interface ConceptSourceRow {
  concept_id: string;
  fetched_at: string | null;
  kind: string;
  publisher: string;
  quote: string;
  title: string;
  url: string;
}

interface SourceUrlRow {
  id: string;
  url: string;
}

export type Extraction =
  { ok: true; value: unknown } | { ok: false; reason: string };

function normalizeGoalInput(input: GoalInput): NormalizedGoalInput {
  return {
    outcome: input.outcome.trim(),
    level: input.level,
    minutesPerDay: input.minutesPerDay ?? DEFAULT_MINUTES_PER_DAY,
    daysPerWeek: input.daysPerWeek ?? DEFAULT_DAYS_PER_WEEK,
  };
}

function toGoalDto(row: GoalRow): GoalDto {
  return {
    id: row.id,
    title: row.title,
    outcome: row.outcome,
    level: row.level,
    minutesPerDay: row.minutes_per_day,
    daysPerWeek: row.days_per_week,
    status: row.status,
    createdAt: row.created_at,
  };
}

function parseStringArray(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

export function extractJsonObject(text: string): Extraction {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    return { ok: false, reason: "Tidak ada objek JSON dalam jawaban AI" };
  }
  try {
    return { ok: true, value: JSON.parse(text.slice(start, end + 1)) };
  } catch {
    return { ok: false, reason: "JSON jawaban AI tidak dapat di-parse" };
  }
}

function buildResearchQueries(outcome: string): string[] {
  const base = outcome.trim().slice(0, 120);
  return [
    `${base} dokumentasi resmi`,
    `${base} roadmap belajar`,
    `${base} tutorial terbaru`,
  ];
}

interface DraftResult {
  draft: RoadmapDraft;
  warning: string | null;
}

async function generateDraft(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: NormalizedGoalInput,
  research: ResearchResult,
  allowedSourceUrls: Set<string> | null
): Promise<DraftResult> {
  const baseMessages = buildRoadmapMessages(input, research);
  let messages: ChatMessage[] = baseMessages;
  let lastReason = "tidak diketahui";
  let warning: string | null = null;

  for (let attempt = 0; attempt < ROADMAP_ATTEMPTS; attempt += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: percobaan kedua (retry) harus berurutan setelah hasil pertama divalidasi
    const result = await generateAI(env, {
      purpose: "roadmap",
      messages,
      maxTokens: ROADMAP_MAX_TOKENS,
      temperature: ROADMAP_TEMPERATURE,
    });
    warning = result.warning ?? warning;
    const extracted = extractJsonObject(result.text);
    if (extracted.ok) {
      const validated = validateRoadmapDraft(
        extracted.value,
        allowedSourceUrls
      );
      if (validated.ok) {
        return { draft: validated.draft, warning };
      }
      lastReason = validated.reason;
    } else {
      lastReason = extracted.reason;
    }
    messages = [
      ...baseMessages,
      { role: "assistant", content: result.text },
      {
        role: "user",
        content: `Output sebelumnya tidak valid: ${lastReason}. Kembalikan HANYA objek JSON valid sesuai skema, tanpa teks lain atau pagar markdown.`,
      },
    ];
  }

  throw new AIError(
    "invalid_ai_output",
    `AI tidak menghasilkan roadmap yang valid setelah ${ROADMAP_ATTEMPTS} percobaan: ${lastReason}`,
    502,
    { reason: lastReason }
  );
}

interface Citation {
  quote: string;
  url: string;
}

function collectCitations(
  draft: RoadmapDraft,
  research: ResearchResult
): Map<string, Citation> {
  const researchByUrl = new Map(
    research.sources.map((source) => [source.url, source])
  );
  const citations = new Map<string, Citation>();
  for (const concept of draft.concepts) {
    for (const source of concept.sources) {
      if (citations.has(source.url)) {
        continue;
      }
      const quote =
        source.quote ||
        researchByUrl.get(source.url)?.quote.slice(0, 1200) ||
        "";
      citations.set(source.url, { url: source.url, quote });
    }
  }
  return citations;
}

async function persistDraft(
  env: Pick<Env, "APP_SECRET" | "DB">,
  input: NormalizedGoalInput,
  draft: RoadmapDraft,
  research: ResearchResult
): Promise<{ goalId: string; roadmapId: string }> {
  await assertActiveRoadmapSlot(env.DB);
  const goalId = newId();
  const roadmapId = newId();
  const now = nowIso();
  const conceptIds = draft.concepts.map(() => newId());
  const researchByUrl = new Map(
    research.sources.map((source) => [source.url, source])
  );
  const citations = collectCitations(draft, research);
  const citedUrls = [...citations.keys()];

  let existingSources: Array<{ id: string; url: string }> = [];
  if (citedUrls.length > 0) {
    const placeholders = citedUrls.map(() => "?").join(", ");
    existingSources = await allRows<{ id: string; url: string }>(
      env.DB,
      `SELECT id, url FROM sources WHERE url IN (${placeholders})`,
      ...citedUrls
    );
  }
  const sourceIdByUrl = new Map(
    existingSources.map((source) => [source.url, source.id])
  );

  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      "INSERT INTO goals (id, title, outcome, level, minutes_per_day, days_per_week, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)"
    ).bind(
      goalId,
      draft.goal_title,
      input.outcome,
      input.level,
      input.minutesPerDay,
      input.daysPerWeek,
      now,
      now
    ),
    env.DB.prepare(
      "INSERT INTO roadmaps (id, goal_id, version, status, summary, approved_at, created_at) VALUES (?, ?, 1, 'active', ?, ?, ?)"
    ).bind(roadmapId, goalId, draft.summary, now, now),
    env.DB.prepare(
      "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
    ).bind(SELECTED_ROADMAP_KEY, roadmapId, now),
  ];

  for (const [index, concept] of draft.concepts.entries()) {
    statements.push(
      env.DB.prepare(
        "INSERT INTO concepts (id, roadmap_id, title, objective, why, mastery_criteria, position, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(
        conceptIds[index],
        roadmapId,
        concept.title,
        concept.objective,
        concept.why,
        JSON.stringify(concept.mastery_criteria),
        index + 1,
        index === 0 ? "available" : "locked",
        now
      )
    );
  }

  for (const [index, concept] of draft.concepts.entries()) {
    for (const prerequisite of concept.prerequisites) {
      statements.push(
        env.DB.prepare(
          "INSERT INTO concept_prerequisites (concept_id, prerequisite_id) VALUES (?, ?)"
        ).bind(conceptIds[index], conceptIds[prerequisite - 1])
      );
    }
  }

  for (const citation of citations.values()) {
    let sourceId = sourceIdByUrl.get(citation.url);
    if (!sourceId) {
      sourceId = newId();
      sourceIdByUrl.set(citation.url, sourceId);
      const researchSource = researchByUrl.get(citation.url);
      statements.push(
        env.DB.prepare(
          "INSERT INTO sources (id, url, title, publisher, fetched_at, quote, kind, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ).bind(
          sourceId,
          citation.url,
          researchSource?.title ?? citation.url,
          researchSource?.publisher ?? "",
          researchSource?.fetchedAt ?? null,
          citation.quote,
          researchSource?.kind ?? "article",
          now
        )
      );
    }
  }
  for (const [index, concept] of draft.concepts.entries()) {
    for (const source of concept.sources) {
      const sourceId = sourceIdByUrl.get(source.url);
      if (sourceId) {
        statements.push(
          env.DB.prepare(
            "INSERT OR IGNORE INTO concept_sources (concept_id, source_id) VALUES (?, ?)"
          ).bind(conceptIds[index], sourceId)
        );
      }
    }
  }

  await env.DB.batch(statements);
  return { goalId, roadmapId };
}

export async function getConceptSources(
  db: D1Database,
  conceptId: string
): Promise<ConceptSourceDto[]> {
  const rows = await allRows<Omit<ConceptSourceRow, "concept_id">>(
    db,
    "SELECT s.url, s.title, s.publisher, s.fetched_at, s.quote, s.kind FROM concept_sources cs JOIN sources s ON s.id = cs.source_id WHERE cs.concept_id = ? ORDER BY s.title ASC",
    conceptId
  );
  return rows.map((row) => ({
    url: row.url,
    title: row.title,
    publisher: row.publisher,
    fetchedAt: row.fetched_at,
    quote: row.quote,
    kind: row.kind === "video" ? "video" : "article",
  }));
}

/** Gabungkan sumber hasil riset ke Concept tanpa menduplikasi URL. */
export async function saveConceptSources(
  db: D1Database,
  conceptId: string,
  incoming: ResearchSource[]
): Promise<void> {
  const unique = new Map<string, ResearchSource>();
  for (const source of incoming) {
    const url = source.url.trim();
    if (url && !unique.has(url)) {
      unique.set(url, { ...source, url });
    }
  }
  if (unique.size === 0) {
    return;
  }
  const urls = [...unique.keys()];
  const placeholders = urls.map(() => "?").join(", ");
  const existingRows = await allRows<SourceUrlRow>(
    db,
    `SELECT id, url FROM sources WHERE url IN (${placeholders})`,
    ...urls
  );
  const sourceIdByUrl = new Map(existingRows.map((row) => [row.url, row.id]));
  const statements: D1PreparedStatement[] = [];
  const now = nowIso();
  for (const source of unique.values()) {
    let sourceId = sourceIdByUrl.get(source.url);
    if (sourceId) {
      statements.push(
        db
          .prepare(
            "UPDATE sources SET title = ?, publisher = ?, fetched_at = ?, quote = ?, kind = ? WHERE id = ?"
          )
          .bind(
            source.title,
            source.publisher,
            source.fetchedAt,
            source.quote,
            source.kind,
            sourceId
          )
      );
    } else {
      sourceId = newId();
      sourceIdByUrl.set(source.url, sourceId);
      statements.push(
        db
          .prepare(
            "INSERT INTO sources (id, url, title, publisher, fetched_at, quote, kind, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
          )
          .bind(
            sourceId,
            source.url,
            source.title,
            source.publisher,
            source.fetchedAt,
            source.quote,
            source.kind,
            now
          )
      );
    }
    statements.push(
      db
        .prepare(
          "INSERT OR IGNORE INTO concept_sources (concept_id, source_id) VALUES (?, ?)"
        )
        .bind(conceptId, sourceId)
    );
  }
  await db.batch(statements);
}

export async function createGoalWithRoadmap(
  env: Pick<Env, "APP_SECRET" | "DB">,
  rawInput: GoalInput
): Promise<CreateGoalResult> {
  const input = normalizeGoalInput(rawInput);
  await assertActiveRoadmapSlot(env.DB);
  const research = await researchTopic(env.DB, env.APP_SECRET, {
    queries: buildResearchQueries(input.outcome),
    maxSearches: RESEARCH_SEARCHES,
    maxPages: RESEARCH_PAGES,
  });
  const allowedSourceUrls = research.available
    ? new Set(research.sources.map((source) => source.url))
    : null;
  const { draft, warning } = await generateDraft(
    env,
    input,
    research,
    allowedSourceUrls
  );
  const { roadmapId } = await persistDraft(env, input, draft, research);
  const roadmap = await getRoadmapById(env.DB, roadmapId);
  if (!roadmap) {
    throw new AIError("roadmap_persist_failed", "Roadmap gagal disimpan.", 500);
  }
  return {
    goal: roadmap.goal,
    roadmap,
    warning,
    researchSources: research.sources.length,
  };
}

export async function listGoals(db: D1Database): Promise<GoalDto[]> {
  const rows = await allRows<GoalRow>(
    db,
    "SELECT * FROM goals ORDER BY created_at DESC, rowid DESC"
  );
  return rows.map(toGoalDto);
}

function toJoinedGoalDto(row: RoadmapJoinRow): GoalDto {
  return {
    id: row.goal_id,
    title: row.goal_title,
    outcome: row.goal_outcome,
    level: row.goal_level,
    minutesPerDay: row.goal_minutes_per_day,
    daysPerWeek: row.goal_days_per_week,
    status: row.goal_status,
    createdAt: row.goal_created_at,
  };
}

function parseFinishedReason(
  row: Pick<RoadmapRow, "finished_reason" | "status">
): FinishedReason | null {
  if (row.finished_reason === "completed" || row.finished_reason === "manual") {
    return row.finished_reason;
  }
  return row.status === "archived" ? "manual" : null;
}

function toRoadmapSummary(row: RoadmapRow): RoadmapSummaryDto {
  return {
    id: row.id,
    goalId: row.goal_id,
    version: row.version,
    status: row.status,
    summary: row.summary,
    approvedAt: row.approved_at,
    createdAt: row.created_at,
    finishedReason: parseFinishedReason(row),
  };
}

export function toRoadmapSummaryDto(roadmap: RoadmapDto): RoadmapSummaryDto {
  return {
    id: roadmap.id,
    goalId: roadmap.goalId,
    version: roadmap.version,
    status: roadmap.status,
    summary: roadmap.summary,
    approvedAt: roadmap.approvedAt,
    createdAt: roadmap.createdAt,
    finishedReason: roadmap.finishedReason,
  };
}

async function buildRoadmapDto(
  db: D1Database,
  row: RoadmapJoinRow
): Promise<RoadmapDto> {
  const conceptRows = await allRows<ConceptRow>(
    db,
    "SELECT * FROM concepts WHERE roadmap_id = ? ORDER BY position ASC",
    row.id
  );
  const prerequisiteRows = await allRows<PrerequisiteRow>(
    db,
    "SELECT cp.concept_id, c.id AS prereq_id, c.title AS prereq_title FROM concept_prerequisites cp JOIN concepts c ON c.id = cp.prerequisite_id WHERE cp.concept_id IN (SELECT id FROM concepts WHERE roadmap_id = ?) ORDER BY c.position ASC",
    row.id
  );
  const sourceRows = await allRows<ConceptSourceRow>(
    db,
    "SELECT cs.concept_id, s.url, s.title, s.publisher, s.fetched_at, s.quote, s.kind FROM concept_sources cs JOIN sources s ON s.id = cs.source_id WHERE cs.concept_id IN (SELECT id FROM concepts WHERE roadmap_id = ?) ORDER BY s.title ASC",
    row.id
  );

  const prerequisitesByConcept = new Map<string, PrerequisiteDto[]>();
  for (const item of prerequisiteRows) {
    const list = prerequisitesByConcept.get(item.concept_id) ?? [];
    list.push({ id: item.prereq_id, title: item.prereq_title });
    prerequisitesByConcept.set(item.concept_id, list);
  }
  const sourcesByConcept = new Map<string, ConceptSourceDto[]>();
  for (const item of sourceRows) {
    const list = sourcesByConcept.get(item.concept_id) ?? [];
    list.push({
      url: item.url,
      title: item.title,
      publisher: item.publisher,
      fetchedAt: item.fetched_at,
      quote: item.quote,
      kind: item.kind === "video" ? "video" : "article",
    });
    sourcesByConcept.set(item.concept_id, list);
  }

  const concepts: ConceptDto[] = conceptRows.map((concept) => ({
    id: concept.id,
    title: concept.title,
    objective: concept.objective,
    why: concept.why,
    masteryCriteria: parseStringArray(concept.mastery_criteria),
    position: concept.position,
    status: concept.status,
    prerequisites: prerequisitesByConcept.get(concept.id) ?? [],
    sources: sourcesByConcept.get(concept.id) ?? [],
  }));

  return {
    ...toRoadmapSummary(row),
    goal: toJoinedGoalDto(row),
    concepts,
  };
}

function listActiveRoadmapRows(db: D1Database): Promise<RoadmapJoinRow[]> {
  return allRows<RoadmapJoinRow>(
    db,
    `${ACTIVE_ROADMAP_SELECT} WHERE r.status = 'active' AND g.status = 'active' ${ACTIVE_ROADMAP_ORDER}`
  );
}

export async function listActiveRoadmaps(
  db: D1Database
): Promise<RoadmapDto[]> {
  const rows = await listActiveRoadmapRows(db);
  return Promise.all(rows.map((row) => buildRoadmapDto(db, row)));
}

export async function getActiveRoadmapById(
  db: D1Database,
  roadmapId: string
): Promise<RoadmapDto | null> {
  const row = await firstRow<RoadmapJoinRow>(
    db,
    `${ACTIVE_ROADMAP_SELECT} WHERE r.id = ? AND r.status = 'active' AND g.status = 'active'`,
    roadmapId
  );
  return row ? buildRoadmapDto(db, row) : null;
}

export async function getRoadmapById(
  db: D1Database,
  roadmapId: string
): Promise<RoadmapDto | null> {
  const row = await firstRow<RoadmapJoinRow>(
    db,
    `${ACTIVE_ROADMAP_SELECT} WHERE r.id = ?`,
    roadmapId
  );
  return row ? buildRoadmapDto(db, row) : null;
}

export async function countActiveRoadmaps(db: D1Database): Promise<number> {
  const row = await firstRow<{ total: number }>(
    db,
    "SELECT COUNT(*) AS total FROM roadmaps r JOIN goals g ON g.id = r.goal_id WHERE r.status = 'active' AND g.status = 'active'"
  );
  return Number(row?.total ?? 0);
}

async function assertActiveRoadmapSlot(db: D1Database): Promise<void> {
  if ((await countActiveRoadmaps(db)) >= MAX_ACTIVE_ROADMAPS) {
    throw new RoadmapError(
      "active_roadmap_limit",
      "Selesaikan atau arsipkan salah satu roadmap dulu.",
      409
    );
  }
}

async function readSelectedRoadmapId(db: D1Database): Promise<string | null> {
  const row = await firstRow<{ value: string }>(
    db,
    "SELECT value FROM settings WHERE key = ?",
    SELECTED_ROADMAP_KEY
  );
  const value = row?.value?.trim() ?? "";
  return value || null;
}

async function writeSelectedRoadmapId(
  db: D1Database,
  roadmapId: string | null
): Promise<void> {
  if (roadmapId) {
    await runQuery(
      db,
      "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      SELECTED_ROADMAP_KEY,
      roadmapId,
      nowIso()
    );
    return;
  }
  await runQuery(
    db,
    "DELETE FROM settings WHERE key = ?",
    SELECTED_ROADMAP_KEY
  );
}

export async function getSelectedRoadmapId(
  db: D1Database
): Promise<string | null> {
  const activeRows = await allRows<{ id: string }>(
    db,
    `SELECT r.id FROM roadmaps r JOIN goals g ON g.id = r.goal_id WHERE r.status = 'active' AND g.status = 'active' ${ACTIVE_ROADMAP_ORDER}`
  );
  const activeIds = new Set(activeRows.map((row) => row.id));
  const stored = await readSelectedRoadmapId(db);
  if (stored && activeIds.has(stored)) {
    return stored;
  }
  const fallback = activeRows[0]?.id ?? null;
  if (stored !== fallback) {
    await writeSelectedRoadmapId(db, fallback);
  }
  return fallback;
}

export async function getSelectedRoadmap(
  db: D1Database
): Promise<RoadmapDto | null> {
  const roadmapId = await getSelectedRoadmapId(db);
  return roadmapId ? getActiveRoadmapById(db, roadmapId) : null;
}

export async function selectRoadmap(
  db: D1Database,
  roadmapId: string
): Promise<void> {
  const row = await firstRow<{ id: string }>(
    db,
    "SELECT r.id FROM roadmaps r JOIN goals g ON g.id = r.goal_id WHERE r.id = ? AND r.status = 'active' AND g.status = 'active'",
    roadmapId
  );
  if (!row) {
    throw new RoadmapError(
      "roadmap_not_found",
      "Roadmap aktif tidak ditemukan.",
      404
    );
  }
  await writeSelectedRoadmapId(db, roadmapId);
}

function terminalRoadmapStatements(
  db: D1Database,
  roadmapId: string,
  goalId: string,
  reason: FinishedReason,
  now: string
): D1PreparedStatement[] {
  return [
    db
      .prepare(
        "UPDATE roadmaps SET status = 'archived', finished_reason = ? WHERE id = ? AND status = 'active'"
      )
      .bind(reason, roadmapId),
    db
      .prepare(
        "UPDATE goals SET status = 'archived', updated_at = ? WHERE id = ? AND status = 'active'"
      )
      .bind(now, goalId),
    db
      .prepare(
        "UPDATE roadmap_proposals SET status = 'rejected', resolved_at = ? WHERE roadmap_id = ? AND status = 'pending'"
      )
      .bind(now, roadmapId),
  ];
}

export async function archiveRoadmap(
  db: D1Database,
  roadmapId: string
): Promise<{ selectedRoadmapId: string | null }> {
  const row = await firstRow<RoadmapJoinRow>(
    db,
    `${ACTIVE_ROADMAP_SELECT} WHERE r.id = ?`,
    roadmapId
  );
  if (!row) {
    throw new RoadmapError(
      "roadmap_not_found",
      "Roadmap tidak ditemukan.",
      404
    );
  }
  if (row.status !== "active" || row.goal_status !== "active") {
    throw new RoadmapError(
      "roadmap_not_active",
      "Roadmap sudah selesai atau diarsipkan.",
      409
    );
  }
  await db.batch(
    terminalRoadmapStatements(db, row.id, row.goal_id, "manual", nowIso())
  );
  return { selectedRoadmapId: await getSelectedRoadmapId(db) };
}

export async function completeRoadmapIfAllMastered(
  db: D1Database,
  roadmapId: string
): Promise<boolean> {
  const counts = await firstRow<{ mastered: number | null; total: number }>(
    db,
    "SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'mastered' THEN 1 ELSE 0 END) AS mastered FROM concepts WHERE roadmap_id = ?",
    roadmapId
  );
  const total = Number(counts?.total ?? 0);
  const mastered = Number(counts?.mastered ?? 0);
  if (total === 0 || mastered !== total) {
    return false;
  }
  const row = await firstRow<RoadmapJoinRow>(
    db,
    `${ACTIVE_ROADMAP_SELECT} WHERE r.id = ?`,
    roadmapId
  );
  if (row?.status !== "active" || row.goal_status !== "active") {
    return false;
  }
  await db.batch(
    terminalRoadmapStatements(db, row.id, row.goal_id, "completed", nowIso())
  );
  await getSelectedRoadmapId(db);
  return true;
}

export async function listRoadmapsOverview(
  db: D1Database
): Promise<RoadmapListDto> {
  const selectedRoadmapId = await getSelectedRoadmapId(db);
  const [activeRows, finishedRows] = await Promise.all([
    listActiveRoadmapRows(db),
    allRows<RoadmapJoinRow>(
      db,
      `${ACTIVE_ROADMAP_SELECT} WHERE r.status = 'archived' ${ACTIVE_ROADMAP_ORDER}`
    ),
  ]);
  const ids = [...activeRows, ...finishedRows].map((row) => row.id);
  const progress = new Map<string, { mastered: number; total: number }>();
  if (ids.length > 0) {
    const placeholders = ids.map(() => "?").join(", ");
    const rows = await allRows<{
      mastered: number | null;
      roadmap_id: string;
      total: number;
    }>(
      db,
      `SELECT roadmap_id, COUNT(*) AS total, SUM(CASE WHEN status = 'mastered' THEN 1 ELSE 0 END) AS mastered FROM concepts WHERE roadmap_id IN (${placeholders}) GROUP BY roadmap_id`,
      ...ids
    );
    for (const row of rows) {
      progress.set(row.roadmap_id, {
        mastered: Number(row.mastered ?? 0),
        total: Number(row.total),
      });
    }
  }
  const toItem = (row: RoadmapJoinRow): RoadmapListItemDto => ({
    goal: toJoinedGoalDto(row),
    roadmap: toRoadmapSummary(row),
    progress: progress.get(row.id) ?? { mastered: 0, total: 0 },
  });
  return {
    selectedRoadmapId,
    active: activeRows.map(toItem),
    finished: finishedRows.map(toItem),
  };
}
