import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/worker/index.ts" with { type: "cf-worker" };

const LOCAL_APP_URL = "http://localhost:5173";
const PRODUCTION_APP_URL = "https://shinpoku.zeniku-kyojinnime.workers.dev";

function environmentFor(mode: string | undefined): string {
  if (mode === "test") {
    return "test";
  }
  if (mode === "development") {
    return "development";
  }
  return "production";
}

export default defineConfig(({ mode }) => {
  const local = mode === "development" || mode === "test";
  return {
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
        APP_URL: bindings.text(local ? LOCAL_APP_URL : PRODUCTION_APP_URL),
        ASSETS: bindings.assets(),
        DB: bindings.d1({ name: "shinpoku" }),
        ENVIRONMENT: bindings.text(environmentFor(mode)),
        INTEGRATION_TOKEN: bindings.secret(),
      },
      observability: { enabled: true },
    },
  };
});
