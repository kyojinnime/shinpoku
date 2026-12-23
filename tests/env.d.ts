/* biome-ignore-all lint/style/noNamespace: augmentasi namespace Cloudflare untuk tipe env test */
/// <reference types="@cloudflare/vitest-plugin/types" />
import type { D1Migration } from "@cloudflare/vitest-plugin";
import type { Env as ShinpokuEnv } from "../src/worker";

declare global {
  namespace Cloudflare {
    interface Env extends ShinpokuEnv {
      TEST_MIGRATIONS: D1Migration[];
    }
  }
}
