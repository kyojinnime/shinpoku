export interface Env {
  APP_SECRET: string;
  APP_URL: string;
  ASSETS: Fetcher;
  DB: D1Database;
  ENVIRONMENT: string;
  INTEGRATION_TOKEN: string;
}

export interface AppEnv {
  Bindings: Env;
}
