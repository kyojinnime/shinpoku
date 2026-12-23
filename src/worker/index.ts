import { Hono } from "hono";
import type { Env } from "./env";
import { goalsRoutes, roadmapRoutes } from "./routes/goals";
import { providersRoutes, settingsRoutes } from "./routes/settings";
import { usageRoutes } from "./routes/usage";

export type { Env } from "./env";

const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", (c) => c.json({ ok: true, name: "shinpoku" }));
app.route("/api/settings", settingsRoutes);
app.route("/api/providers", providersRoutes);
app.route("/api/usage", usageRoutes);
app.route("/api/goals", goalsRoutes);
app.route("/api/roadmap", roadmapRoutes);

export default app;
