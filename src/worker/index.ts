import { Hono } from "hono";
import type { Env } from "./env";
import { providersRoutes, settingsRoutes } from "./routes/settings";

export type { Env } from "./env";

const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", (c) => c.json({ ok: true, name: "shinpoku" }));
app.route("/api/settings", settingsRoutes);
app.route("/api/providers", providersRoutes);

export default app;
