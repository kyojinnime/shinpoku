import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/worker/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "shinpoku",
    compatibilityDate: "2026-12-23",
    entrypoint,
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    env: {
      APP_SECRET: bindings.secret(),
      APP_URL: bindings.text("http://localhost:5173"),
      ASSETS: bindings.assets(),
      DB: bindings.d1({ name: "shinpoku" }),
      ENVIRONMENT: bindings.text("development"),
      INTEGRATION_TOKEN: bindings.secret(),
    },
    observability: { enabled: true },
  },
});
