import type { Context } from "hono";
import { Hono } from "hono";
import type { AppEnv } from "../env";
import {
  applicationAnswerSchema,
  quickCheckAnswerSchema,
  recallAnswerSchema,
  selfCheckSchema,
  teachBackAnswerSchema,
} from "../lib/schemas";
import {
  getToday,
  getTodayLesson,
  SessionError,
  selfCheck,
  submitApplication,
  submitQuickCheck,
  submitRecall,
  submitTeachBack,
} from "../services/session";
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
  if (error instanceof SessionError) {
    return jsonError(c, error.status, error.code, error.message);
  }
  if (error instanceof SettingsError) {
    return jsonError(c, error.status, error.code, error.message);
  }
  throw error;
}

export const todayRoutes = new Hono<AppEnv>();

todayRoutes.get("/", async (c) => {
  try {
    return c.json(await getToday(c.env));
  } catch (error) {
    return handleError(c, error);
  }
});

todayRoutes.get("/lesson", async (c) => {
  try {
    const roadmapId = c.req.query("roadmapId")?.trim() || undefined;
    return c.json(await getTodayLesson(c.env, roadmapId));
  } catch (error) {
    return handleError(c, error);
  }
});

todayRoutes.post("/quick-check", async (c) => {
  try {
    const parsed = quickCheckAnswerSchema.safeParse(await readJson(c));
    if (!parsed.success) {
      return jsonError(c, 400, "validation_error", "Input tidak valid", {
        issues: parsed.error.issues,
      });
    }
    return c.json(await submitQuickCheck(c.env, parsed.data));
  } catch (error) {
    return handleError(c, error);
  }
});

todayRoutes.post("/recall", async (c) => {
  try {
    const parsed = recallAnswerSchema.safeParse(await readJson(c));
    if (!parsed.success) {
      return jsonError(c, 400, "validation_error", "Input tidak valid", {
        issues: parsed.error.issues,
      });
    }
    return c.json(await submitRecall(c.env, parsed.data));
  } catch (error) {
    return handleError(c, error);
  }
});

todayRoutes.post("/teach-back", async (c) => {
  try {
    const parsed = teachBackAnswerSchema.safeParse(await readJson(c));
    if (!parsed.success) {
      return jsonError(c, 400, "validation_error", "Input tidak valid", {
        issues: parsed.error.issues,
      });
    }
    return c.json(await submitTeachBack(c.env, parsed.data));
  } catch (error) {
    return handleError(c, error);
  }
});

todayRoutes.post("/application", async (c) => {
  try {
    const parsed = applicationAnswerSchema.safeParse(await readJson(c));
    if (!parsed.success) {
      return jsonError(c, 400, "validation_error", "Input tidak valid", {
        issues: parsed.error.issues,
      });
    }
    return c.json(await submitApplication(c.env, parsed.data));
  } catch (error) {
    return handleError(c, error);
  }
});

todayRoutes.post("/self-check", async (c) => {
  try {
    const parsed = selfCheckSchema.safeParse(await readJson(c));
    if (!parsed.success) {
      return jsonError(c, 400, "validation_error", "Input tidak valid", {
        issues: parsed.error.issues,
      });
    }
    return c.json(await selfCheck(c.env, parsed.data));
  } catch (error) {
    return handleError(c, error);
  }
});
