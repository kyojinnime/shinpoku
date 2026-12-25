import type { Context } from "hono";
import { Hono } from "hono";
import type {
  IntegrationBudgetDto,
  IntegrationConceptDto,
  IntegrationConceptSummaryDto,
  IntegrationContextDto,
  IntegrationContextRoadmapDto,
  IntegrationGoalDto,
  IntegrationTodayDto,
  IntegrationTodayRoadmapDto,
} from "../../shared/integration";
import type { GoalDto, RoadmapDto } from "../../shared/roadmap";
import { firstRow } from "../db";
import type { AppEnv, Env } from "../env";
import { createRateLimiter } from "../lib/rate-limit";
import {
  chatLogInputSchema,
  integrationProposalSchema,
  researchInputSchema,
} from "../lib/schemas";
import {
  getBudgetStatus,
  getTimezone,
  toLocalDateString,
} from "../services/budget";
import { insertTelegramMessage } from "../services/chat";
import { createProposal, ProposalError } from "../services/proposals";
import { researchTopic } from "../services/research";
import {
  getActiveRoadmapById,
  getSelectedRoadmap,
  getSelectedRoadmapId,
  listActiveRoadmaps,
} from "../services/roadmap";
import { getToday, SessionError } from "../services/session";
import { jsonError } from "./settings";

const BEARER_PATTERN = /^Bearer\s+(?<token>.+)$/iu;
const TRAILING_SLASHES = /\/+$/u;
const RATE_LIMIT_PER_MINUTE = 60;

const limiter = createRateLimiter({
  limit: RATE_LIMIT_PER_MINUTE,
  windowMs: 60_000,
});

async function tokensMatch(
  provided: string,
  expected: string
): Promise<boolean> {
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const bytesA = new Uint8Array(a);
  const bytesB = new Uint8Array(b);
  let diff = 0;
  for (let index = 0; index < bytesA.length; index += 1) {
    // biome-ignore lint/suspicious/noBitwiseOperators: perbandingan token timing-safe butuh XOR bitwise
    diff |= (bytesA[index] ?? 0) ^ (bytesB[index] ?? 0);
  }
  return diff === 0;
}

function normalizeAppUrl(raw: string): string {
  const trimmed = raw.trim().replace(TRAILING_SLASHES, "");
  return trimmed || "http://localhost:5173";
}

function toBudgetDto(
  status: Awaited<ReturnType<typeof getBudgetStatus>>
): IntegrationBudgetDto {
  return {
    budgetCapUsd: status.budgetCapUsd,
    level: status.level,
    monthKey: status.monthKey,
    percent: status.percent,
    spentUsd: status.spentUsd,
  };
}

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

function validationError(c: Context, issues: unknown) {
  return jsonError(c, 400, "validation_error", "Input tidak valid", { issues });
}

function handleError(c: Context, error: unknown) {
  if (error instanceof SessionError) {
    return jsonError(c, error.status, error.code, error.message);
  }
  throw error;
}

function toIntegrationGoal(goal: GoalDto): IntegrationGoalDto {
  return {
    daysPerWeek: goal.daysPerWeek,
    id: goal.id,
    level: goal.level,
    minutesPerDay: goal.minutesPerDay,
    outcome: goal.outcome,
    status: goal.status,
    title: goal.title,
  };
}

function toIntegrationConcepts(
  roadmap: RoadmapDto
): IntegrationConceptSummaryDto[] {
  return roadmap.concepts.map((concept) => ({
    id: concept.id,
    position: concept.position,
    status: concept.status,
    title: concept.title,
  }));
}

function toIntegrationCurrent(
  roadmap: RoadmapDto
): IntegrationConceptDto | null {
  const current =
    roadmap.concepts.find((concept) => concept.status === "learning") ??
    roadmap.concepts.find((concept) => concept.status === "available") ??
    null;
  return current
    ? {
        id: current.id,
        title: current.title,
        why: current.why,
        masteryCriteria: current.masteryCriteria,
        position: current.position,
        status: current.status,
      }
    : null;
}

async function buildContextRoadmap(
  env: Env,
  roadmap: RoadmapDto,
  today: string,
  selectedRoadmapId: string | null
): Promise<IntegrationContextRoadmapDto> {
  const [dueRow, lastSession] = await Promise.all([
    firstRow<{ total: number }>(
      env.DB,
      "SELECT COUNT(*) AS total FROM review_items ri JOIN concepts c ON c.id = ri.concept_id WHERE c.roadmap_id = ? AND ri.due_at <= ?",
      roadmap.id,
      today
    ),
    firstRow<{ completed_at: string | null; local_date: string }>(
      env.DB,
      "SELECT local_date, completed_at FROM sessions WHERE goal_id = ? AND status = 'completed' ORDER BY local_date DESC, created_at DESC LIMIT 1",
      roadmap.goalId
    ),
  ]);
  return {
    concepts: toIntegrationConcepts(roadmap),
    currentConcept: toIntegrationCurrent(roadmap),
    dueReviews: Number(dueRow?.total ?? 0),
    goal: toIntegrationGoal(roadmap.goal),
    lastCompletedSession: lastSession
      ? {
          localDate: lastSession.local_date,
          completedAt: lastSession.completed_at,
        }
      : null,
    progress: {
      mastered: roadmap.concepts.filter(
        (concept) => concept.status === "mastered"
      ).length,
      total: roadmap.concepts.length,
    },
    roadmap: {
      id: roadmap.id,
      version: roadmap.version,
      summary: roadmap.summary,
    },
    selected: roadmap.id === selectedRoadmapId,
  };
}

async function buildContext(env: Env): Promise<IntegrationContextDto> {
  const now = new Date();
  const [roadmaps, selectedRoadmapId, budget, timezone] = await Promise.all([
    listActiveRoadmaps(env.DB),
    getSelectedRoadmapId(env.DB),
    getBudgetStatus(env.DB, now),
    getTimezone(env.DB),
  ]);
  const appUrl = normalizeAppUrl(env.APP_URL);
  const budgetDto = toBudgetDto(budget);
  const today = toLocalDateString(now, timezone);
  const items = await Promise.all(
    roadmaps.map((roadmap) =>
      buildContextRoadmap(env, roadmap, today, selectedRoadmapId)
    )
  );
  const selected = items.find((item) => item.selected) ?? items[0] ?? null;
  return {
    appUrl,
    budget: budgetDto,
    concepts: selected?.concepts ?? [],
    currentConcept: selected?.currentConcept ?? null,
    dueReviews: selected?.dueReviews ?? 0,
    goal: selected?.goal ?? null,
    lastCompletedSession: selected?.lastCompletedSession ?? null,
    progress: selected?.progress ?? { mastered: 0, total: 0 },
    roadmap: selected?.roadmap ?? null,
    roadmaps: items,
    selectedRoadmapId,
  };
}

export const integrationRoutes = new Hono<AppEnv>();

integrationRoutes.use("*", async (c, next) => {
  const expected = c.env.INTEGRATION_TOKEN?.trim() ?? "";
  const match = BEARER_PATTERN.exec(c.req.header("authorization") ?? "");
  const provided = match?.groups?.token?.trim() ?? "";
  if (!(expected && provided && (await tokensMatch(provided, expected)))) {
    return jsonError(
      c,
      401,
      "unauthorized",
      "Token integrasi tidak valid atau tidak ada."
    );
  }
  const client = c.req.header("cf-connecting-ip") ?? "local";
  const result = limiter.check(client);
  if (!result.allowed) {
    c.header("Retry-After", String(result.retryAfterSeconds));
    return jsonError(
      c,
      429,
      "rate_limited",
      "Terlalu banyak permintaan integrasi. Coba lagi nanti."
    );
  }
  await next();
});

integrationRoutes.get("/context", async (c) =>
  c.json(await buildContext(c.env))
);

integrationRoutes.get("/today", async (c) => {
  try {
    const today = await getToday(c.env);
    const [budget, selectedRoadmapId] = await Promise.all([
      getBudgetStatus(c.env.DB),
      getSelectedRoadmapId(c.env.DB),
    ]);
    const appUrl = normalizeAppUrl(c.env.APP_URL);
    const link = `${appUrl}/today`;
    const items: IntegrationTodayRoadmapDto[] = [];
    for (const item of today.roadmaps) {
      // biome-ignore lint/performance/noAwaitInLoops: jumlah roadmap aktif maksimal 3 dan urutan stabil
      const dueRow = await firstRow<{ total: number }>(
        c.env.DB,
        "SELECT COUNT(*) AS total FROM review_items ri JOIN concepts c ON c.id = ri.concept_id WHERE c.roadmap_id = ? AND ri.due_at <= ?",
        item.roadmap.id,
        today.localDate
      );
      items.push({
        concept: item.session.concept
          ? {
              id: item.session.concept.id,
              title: item.session.concept.title,
              why: item.session.concept.why,
              masteryCriteria: item.session.concept.masteryCriteria,
            }
          : null,
        dueReviews: Number(dueRow?.total ?? 0),
        goalTitle: item.goal.title,
        link,
        progress: item.progress,
        roadmapId: item.roadmap.id,
        selected: item.roadmap.id === selectedRoadmapId,
        sessionStatus: item.session.status,
        teachBackPrompt: item.session.teachBackPrompt,
      });
    }
    const selected = items.find((item) => item.selected) ?? items[0];
    const body: IntegrationTodayDto = {
      appUrl,
      budget: toBudgetDto(budget),
      concept: selected?.concept ?? null,
      dueReviews: selected?.dueReviews ?? 0,
      goalTitle: selected?.goalTitle ?? null,
      link,
      localDate: today.localDate,
      progress: selected?.progress ?? { mastered: 0, total: 0 },
      roadmaps: items,
      sessionStatus: selected?.sessionStatus ?? "none",
      teachBackPrompt: selected?.teachBackPrompt ?? null,
    };
    return c.json(body);
  } catch (error) {
    return handleError(c, error);
  }
});

integrationRoutes.post("/research", async (c) => {
  const parsed = researchInputSchema.safeParse(await readJson(c));
  if (!parsed.success) {
    return validationError(c, parsed.error.issues);
  }
  return c.json(await researchTopic(c.env.DB, c.env.APP_SECRET, parsed.data));
});

integrationRoutes.post("/chat-log", async (c) => {
  const parsed = chatLogInputSchema.safeParse(await readJson(c));
  if (!parsed.success) {
    return validationError(c, parsed.error.issues);
  }
  const message = await insertTelegramMessage(c.env.DB, parsed.data);
  return c.json({ message }, 201);
});

integrationRoutes.post("/roadmap/propose", async (c) => {
  const parsed = integrationProposalSchema.safeParse(await readJson(c));
  if (!parsed.success) {
    return validationError(c, parsed.error.issues);
  }
  const requestedRoadmapId = parsed.data.roadmap_id;
  const roadmap = requestedRoadmapId
    ? await getActiveRoadmapById(c.env.DB, requestedRoadmapId)
    : await getSelectedRoadmap(c.env.DB);
  if (!roadmap) {
    return jsonError(
      c,
      404,
      "roadmap_not_found",
      requestedRoadmapId
        ? "Roadmap aktif tidak ditemukan."
        : "Belum ada goal atau roadmap. Buat goal pertamamu dulu."
    );
  }
  try {
    const proposal = await createProposal(c.env.DB, {
      channel: "telegram",
      patch: parsed.data.patch,
      roadmapId: roadmap.id,
      summary: parsed.data.summary,
    });
    return c.json({ proposal }, 201);
  } catch (error) {
    if (error instanceof ProposalError) {
      return jsonError(c, error.status, error.code, error.message);
    }
    throw error;
  }
});
