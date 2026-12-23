import { Hono } from "hono";
import type { AppEnv } from "../env";
import { getUsageSummary } from "../services/usage";

export const usageRoutes = new Hono<AppEnv>();

usageRoutes.get("/", async (c) => c.json(await getUsageSummary(c.env.DB)));
