import type { Context } from "hono";
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { goalInputSchema } from "../lib/schemas";
import { AIError } from "../services/ai";
import {
  archiveRoadmap,
  createGoalWithRoadmap,
  getActiveRoadmapById,
  getSelectedRoadmap,
  listGoals,
  listRoadmapsOverview,
  RoadmapError,
  selectRoadmap,
} from "../services/roadmap";
import { SettingsError } from "../services/settings";
import { jsonError } from "./settings";

async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch (error) {
    throw new SettingsError("invalid_json", "Body JSON tidak valid", 400, {
      cause: error,
    });
  }
}

function handleError(c: Context, error: unknown) {
  if (error instanceof AIError) {
    const status =
      error.status === 400 || error.status === 402 || error.status === 502
        ? error.status
        : 502;
    return jsonError(c, status, error.code, error.message, error.details);
  }
  if (error instanceof RoadmapError) {
    return jsonError(c, error.status, error.code, error.message);
  }
  if (error instanceof SettingsError) {
    return jsonError(c, error.status, error.code, error.message);
  }
  throw error;
}

export const goalsRoutes = new Hono<AppEnv>();

goalsRoutes.get("/", async (c) => c.json({ goals: await listGoals(c.env.DB) }));

goalsRoutes.post("/", async (c) => {
  try {
    const body = await readJson(c);
    const parsed = goalInputSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, "validation_error", "Input tidak valid", {
        issues: parsed.error.issues,
      });
    }
    const result = await createGoalWithRoadmap(c.env, parsed.data);
    return c.json(result, 201);
  } catch (error) {
    return handleError(c, error);
  }
});

export const roadmapRoutes = new Hono<AppEnv>();

roadmapRoutes.get("/", async (c) => {
  const requestedId = c.req.query("roadmapId")?.trim();
  const roadmap = requestedId
    ? await getActiveRoadmapById(c.env.DB, requestedId)
    : await getSelectedRoadmap(c.env.DB);
  if (!roadmap) {
    return jsonError(
      c,
      404,
      "roadmap_not_found",
      requestedId
        ? "Roadmap aktif tidak ditemukan."
        : "Belum ada goal atau roadmap. Buat goal pertamamu dulu."
    );
  }
  return c.json({ roadmap });
});

export const roadmapsRoutes = new Hono<AppEnv>();

roadmapsRoutes.get("/", async (c) =>
  c.json(await listRoadmapsOverview(c.env.DB))
);

roadmapsRoutes.post("/:id/select", async (c) => {
  try {
    const roadmapId = c.req.param("id");
    await selectRoadmap(c.env.DB, roadmapId);
    return c.json({ selectedRoadmapId: roadmapId });
  } catch (error) {
    return handleError(c, error);
  }
});

roadmapsRoutes.post("/:id/archive", async (c) => {
  try {
    const result = await archiveRoadmap(c.env.DB, c.req.param("id"));
    return c.json({ ok: true, selectedRoadmapId: result.selectedRoadmapId });
  } catch (error) {
    return handleError(c, error);
  }
});
