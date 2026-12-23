import { Hono } from "hono";

export interface Env {
  APP_SECRET: string;
  APP_URL: string;
  ASSETS: Fetcher;
  DB: D1Database;
  ENVIRONMENT: string;
  INTEGRATION_TOKEN: string;
}

const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", (c) => c.json({ ok: true, name: "shinpoku" }));

export default app;
