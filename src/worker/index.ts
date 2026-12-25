import { Hono } from "hono";
import type { Env } from "./env";
import { securityHeaders } from "./middleware/security";
import { chatRoutes } from "./routes/chat";
import { exportRoutes } from "./routes/export";
import { goalsRoutes, roadmapRoutes, roadmapsRoutes } from "./routes/goals";
import { integrationRoutes } from "./routes/integration";
import { proposalsRoutes } from "./routes/proposals";
import { providersRoutes, settingsRoutes } from "./routes/settings";
import { todayRoutes } from "./routes/today";
import { usageRoutes } from "./routes/usage";

export type { Env } from "./env";

const app = new Hono<{ Bindings: Env }>();

app.use("*", securityHeaders);
app.get("/api/health", (c) => c.json({ ok: true, name: "shinpoku" }));
app.route("/api/settings", settingsRoutes);
app.route("/api/providers", providersRoutes);
app.route("/api/usage", usageRoutes);
app.route("/api/goals", goalsRoutes);
app.route("/api/roadmap/proposals", proposalsRoutes);
app.route("/api/roadmap", roadmapRoutes);
app.route("/api/roadmaps", roadmapsRoutes);
app.route("/api/today", todayRoutes);
app.route("/api/chat", chatRoutes);
app.route("/api/integration", integrationRoutes);
app.route("/api/export", exportRoutes);

export default app;
