import type { Context } from "hono";
import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AppEnv } from "../env";
import { providerInputSchema, settingsUpdateSchema } from "../lib/schemas";
import { testProviderConnection } from "../services/provider-test";
import {
  activateProvider,
  createProvider,
  deleteProvider,
  getSettings,
  listProviders,
  SettingsError,
  updateProvider,
  updateSettings,
} from "../services/settings";

export function jsonError(
  c: Context,
  status: ContentfulStatusCode,
  code: string,
  message: string,
  details?: unknown
) {
  return c.json(
    { error: { code, message, ...(details === undefined ? {} : { details }) } },
    status
  );
}

async function readJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch (error) {
    throw new SettingsError("invalid_json", "Body JSON tidak valid", 400, {
      cause: error,
    });
  }
}

function settingsErrorResponse(c: Context, error: unknown) {
  if (error instanceof SettingsError) {
    return jsonError(c, error.status, error.code, error.message);
  }
  throw error;
}

export const settingsRoutes = new Hono<AppEnv>();

settingsRoutes.get("/", async (c) =>
  c.json(await getSettings(c.env.DB, c.env.APP_SECRET))
);

settingsRoutes.put("/", async (c) => {
  try {
    const body = await readJsonBody(c);
    const parsed = settingsUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, "validation_error", "Input tidak valid", {
        issues: parsed.error.issues,
      });
    }
    return c.json(
      await updateSettings(c.env.DB, c.env.APP_SECRET, parsed.data)
    );
  } catch (error) {
    return settingsErrorResponse(c, error);
  }
});

export const providersRoutes = new Hono<AppEnv>();

providersRoutes.get("/", async (c) =>
  c.json({ providers: await listProviders(c.env.DB, c.env.APP_SECRET) })
);

providersRoutes.post("/", async (c) => {
  try {
    const body = await readJsonBody(c);
    const parsed = providerInputSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, "validation_error", "Input tidak valid", {
        issues: parsed.error.issues,
      });
    }
    const provider = await createProvider(
      c.env.DB,
      c.env.APP_SECRET,
      parsed.data
    );
    return c.json({ provider }, 201);
  } catch (error) {
    return settingsErrorResponse(c, error);
  }
});

providersRoutes.put("/:id", async (c) => {
  try {
    const body = await readJsonBody(c);
    const parsed = providerInputSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, "validation_error", "Input tidak valid", {
        issues: parsed.error.issues,
      });
    }
    const provider = await updateProvider(
      c.env.DB,
      c.env.APP_SECRET,
      c.req.param("id"),
      parsed.data
    );
    return c.json({ provider });
  } catch (error) {
    return settingsErrorResponse(c, error);
  }
});

providersRoutes.delete("/:id", async (c) => {
  try {
    await deleteProvider(c.env.DB, c.req.param("id"));
    return c.json({ ok: true });
  } catch (error) {
    return settingsErrorResponse(c, error);
  }
});

providersRoutes.post("/:id/activate", async (c) => {
  try {
    const provider = await activateProvider(
      c.env.DB,
      c.env.APP_SECRET,
      c.req.param("id")
    );
    return c.json({ provider });
  } catch (error) {
    return settingsErrorResponse(c, error);
  }
});

providersRoutes.post("/:id/test", async (c) => {
  try {
    const result = await testProviderConnection(
      c.env.DB,
      c.env.APP_SECRET,
      c.req.param("id")
    );
    return c.json({ result });
  } catch (error) {
    return settingsErrorResponse(c, error);
  }
});
