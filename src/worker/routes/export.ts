import { Hono } from "hono";
import type { AppEnv } from "../env";
import { toLocalDateString } from "../services/budget";
import { buildExport } from "../services/export";

export const exportRoutes = new Hono<AppEnv>();

exportRoutes.get("/", async (c) => {
  const payload = await buildExport(c.env.DB);
  const filename = `shinpoku-export-${toLocalDateString(new Date(), "UTC")}.json`;
  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
});
