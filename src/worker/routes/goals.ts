import type { Context } from "hono";
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { goalInputSchema } from "../lib/schemas";
import { AIError } from "../services/ai";
import {
  createGoalWithRoadmap,
  getActiveRoadmap,
  listGoals,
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
  const roadmap = await getActiveRoadmap(c.env.DB);
  if (!roadmap) {
    return jsonError(
      c,
      404,
      "roadmap_not_found",
      "Belum ada goal atau roadmap. Buat goal pertamamu dulu."
    );
  }
  return c.json({ roadmap });
});
