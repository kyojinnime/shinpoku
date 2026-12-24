import type { ResearchResult, ResearchSource } from "../../shared/research";
import type {
  ConceptDto,
  ConceptSourceDto,
  ConceptStatus,
  CreateGoalResult,
  GoalDto,
  GoalInput,
  GoalLevel,
  GoalStatus,
  PrerequisiteDto,
  RoadmapDto,
} from "../../shared/roadmap";
import type { ChatMessage } from "../adapters/types";
import { allRows, firstRow, newId, nowIso } from "../db";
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
  goal_id: string;
  id: string;
  status: string;
  summary: string;
  version: number;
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
): Promise<string> {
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
  return goalId;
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
  await persistDraft(env, input, draft, research);
  const roadmap = await getActiveRoadmap(env.DB);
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

export async function getActiveRoadmap(
  db: D1Database
): Promise<RoadmapDto | null> {
  const goal = await firstRow<GoalRow>(
    db,
    "SELECT * FROM goals WHERE status = 'active' ORDER BY created_at DESC, rowid DESC LIMIT 1"
  );
  if (!goal) {
    return null;
  }
  const roadmap = await firstRow<RoadmapRow>(
    db,
    "SELECT * FROM roadmaps WHERE goal_id = ? AND status = 'active' ORDER BY version DESC, created_at DESC LIMIT 1",
    goal.id
  );
  if (!roadmap) {
    return null;
  }
  const conceptRows = await allRows<ConceptRow>(
    db,
    "SELECT * FROM concepts WHERE roadmap_id = ? ORDER BY position ASC",
    roadmap.id
  );
  const prerequisiteRows = await allRows<PrerequisiteRow>(
    db,
    "SELECT cp.concept_id, c.id AS prereq_id, c.title AS prereq_title FROM concept_prerequisites cp JOIN concepts c ON c.id = cp.prerequisite_id WHERE cp.concept_id IN (SELECT id FROM concepts WHERE roadmap_id = ?) ORDER BY c.position ASC",
    roadmap.id
  );
  const sourceRows = await allRows<ConceptSourceRow>(
    db,
    "SELECT cs.concept_id, s.url, s.title, s.publisher, s.fetched_at, s.quote, s.kind FROM concept_sources cs JOIN sources s ON s.id = cs.source_id WHERE cs.concept_id IN (SELECT id FROM concepts WHERE roadmap_id = ?) ORDER BY s.title ASC",
    roadmap.id
  );

  const prerequisitesByConcept = new Map<string, PrerequisiteDto[]>();
  for (const row of prerequisiteRows) {
    const list = prerequisitesByConcept.get(row.concept_id) ?? [];
    list.push({ id: row.prereq_id, title: row.prereq_title });
    prerequisitesByConcept.set(row.concept_id, list);
  }
  const sourcesByConcept = new Map<string, ConceptSourceDto[]>();
  for (const row of sourceRows) {
    const list = sourcesByConcept.get(row.concept_id) ?? [];
    list.push({
      url: row.url,
      title: row.title,
      publisher: row.publisher,
      fetchedAt: row.fetched_at,
      quote: row.quote,
      kind: row.kind === "video" ? "video" : "article",
    });
    sourcesByConcept.set(row.concept_id, list);
  }

  const concepts: ConceptDto[] = conceptRows.map((row) => ({
    id: row.id,
    title: row.title,
    objective: row.objective,
    why: row.why,
    masteryCriteria: parseStringArray(row.mastery_criteria),
    position: row.position,
    status: row.status,
    prerequisites: prerequisitesByConcept.get(row.id) ?? [],
    sources: sourcesByConcept.get(row.id) ?? [],
  }));

  return {
    id: roadmap.id,
    goalId: roadmap.goal_id,
    version: roadmap.version,
    status: roadmap.status,
    summary: roadmap.summary,
    approvedAt: roadmap.approved_at,
    createdAt: roadmap.created_at,
    goal: toGoalDto(goal),
    concepts,
  };
}
