#!/usr/bin/env bun
/**
 * Klien CLI endpoint integrasi Shinpoku untuk OpenClaw.
 * Env wajib: SHINPOKU_URL, INTEGRATION_TOKEN.
 * Env opsional Access service token: CF-Access-Client-Id, CF-Access-Client-Secret.
 */

type Json = Record<string, unknown>;

function fail(message: string, code = 1): never {
  console.error(`shinpoku: ${message}`);
  process.exit(code);
}

function parseFlags(args: string[]): {
  flags: Map<string, string[]>;
  help: boolean;
} {
  const flags = new Map<string, string[]>();
  let help = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (arg === "--help" || arg === "-h") {
      help = true;
      continue;
    }
    if (!arg.startsWith("--")) {
      fail(`argumen tidak dikenal: ${arg}`);
    }
    const key = arg.slice(2);
    const value = args[index + 1];
    if (value === undefined || value.startsWith("--")) {
      fail(`flag --${key} butuh nilai`);
    }
    const list = flags.get(key) ?? [];
    list.push(value);
    flags.set(key, list);
    index += 1;
  }
  return { flags, help };
}

function one(flags: Map<string, string[]>, key: string): string | undefined {
  return flags.get(key)?.at(-1);
}

function required(flags: Map<string, string[]>, key: string): string {
  const value = one(flags, key)?.trim();
  if (!value) {
    fail(`flag --${key} wajib diisi`);
  }
  return value;
}

const USAGE = `Pemakaian:
  bun shinpoku.ts context
  bun shinpoku.ts today
  bun shinpoku.ts remind
  bun shinpoku.ts research --query "..." [--query "..."] [--max-searches 3] [--max-pages 3]
  bun shinpoku.ts chat-log --role user|assistant --content "..."
  bun shinpoku.ts propose --summary "..." --operations '[{"op":"update_concept",...}]' [--roadmap-id <uuid>]

Env: SHINPOKU_URL, INTEGRATION_TOKEN, opsional CF-Access-Client-Id + CF-Access-Client-Secret.`;

function config(): { baseUrl: string; token: string; accessHeaders: Record<string, string> } {
  const baseUrl = (process.env.SHINPOKU_URL ?? "").trim().replace(/\/+$/u, "");
  const token = (process.env.INTEGRATION_TOKEN ?? "").trim();
  if (!baseUrl) {
    fail("SHINPOKU_URL belum diset (contoh: https://shinpoku.<subdomain>.workers.dev)");
  }
  if (!token) {
    fail("INTEGRATION_TOKEN belum diset");
  }
  const accessId = (process.env.CF_ACCESS_CLIENT_ID ?? "").trim();
  const accessSecret = (process.env.CF_ACCESS_CLIENT_SECRET ?? "").trim();
  if (Boolean(accessId) !== Boolean(accessSecret)) {
    fail("CF-Access-Client-Id dan CF-Access-Client-Secret harus diisi berdua atau dikosongkan");
  }
  const accessHeaders: Record<string, string> = accessId
    ? {
        "CF-Access-Client-Id": accessId,
        "CF-Access-Client-Secret": accessSecret,
      }
    : {};
  return { baseUrl, token, accessHeaders };
}

async function call(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  options: { allowNotFound?: boolean } = {}
): Promise<Json> {
  const { baseUrl, token, accessHeaders } = config();
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/integration${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...accessHeaders,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    fail(`gagal terhubung ke ${baseUrl}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const text = await response.text();
  let payload: Json | null = null;
  try {
    payload = JSON.parse(text) as Json;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    if (response.status === 404 && options.allowNotFound) {
      return { notFound: true };
    }
    const error = payload?.error as { code?: string; message?: string } | undefined;
    const detail =
      error?.message ? `${error.message}${error.code ? ` [${error.code}]` : ""}` : text.slice(0, 300);
    const hint =
      response.status === 401
        ? " Periksa INTEGRATION_TOKEN dan (di production) header Access service token."
        : response.status === 429
          ? " Terlalu banyak permintaan; coba lagi sebentar."
          : "";
    fail(`HTTP ${response.status}: ${detail}.${hint}`);
  }
  if (!payload) {
    fail("respons server bukan JSON");
  }
  return payload;
}

function formatRoadmapReminder(item: Json, fallbackLink: string): string {
  const lines: string[] = [];
  const goalTitle = typeof item.goalTitle === "string" ? item.goalTitle : "Goal belajar";
  lines.push(`📚 ${goalTitle}`);
  const concept = item.concept as
    | { title?: string; why?: string; masteryCriteria?: string[] }
    | null
    | undefined;
  if (concept?.title) {
    lines.push(`Hari ini: ${concept.title}`);
    if (concept.why) {
      lines.push(`Kenapa: ${concept.why}`);
    }
    const criteria = Array.isArray(concept.masteryCriteria) ? concept.masteryCriteria : [];
    if (criteria.length > 0) {
      lines.push("Kriteria mastery:");
      for (const criterion of criteria.slice(0, 3)) {
        lines.push(`- ${criterion}`);
      }
    }
  } else {
    lines.push("Sesi hari ini sudah selesai atau tidak ada konsep baru.");
  }
  const dueReviews = typeof item.dueReviews === "number" ? item.dueReviews : 0;
  if (dueReviews > 0) {
    lines.push(`Review due: ${dueReviews} item`);
  }
  const link = typeof item.link === "string" && item.link ? item.link : fallbackLink;
  if (link) {
    lines.push(`Buka: ${link}`);
  }
  return lines.join("\n");
}

function formatReminder(today: Json): string {
  const fallbackLink = typeof today.link === "string" ? today.link : "";
  if (Array.isArray(today.roadmaps)) {
    const items = today.roadmaps as Json[];
    if (items.length === 0) {
      return "Belum ada roadmap aktif.";
    }
    return items
      .map((item) => formatRoadmapReminder(item, fallbackLink))
      .join("\n\n");
  }
  return formatRoadmapReminder(today, fallbackLink);
}

const [command, ...rest] = process.argv.slice(2);
if (!command || command === "--help" || command === "-h") {
  console.log(USAGE);
  process.exit(command ? 0 : 1);
}
const { flags, help } = parseFlags(rest);
if (help) {
  console.log(USAGE);
  process.exit(0);
}

if (command === "context") {
  console.log(JSON.stringify(await call("GET", "/context"), null, 2));
} else if (command === "today") {
  console.log(JSON.stringify(await call("GET", "/today"), null, 2));
} else if (command === "remind") {
  const today = await call("GET", "/today", undefined, { allowNotFound: true });
  console.log(today.notFound ? "Belum ada roadmap aktif." : formatReminder(today));
} else if (command === "research") {
  const queries = (flags.get("query") ?? []).map((item) => item.trim()).filter(Boolean);
  if (queries.length === 0) {
    fail("butuh minimal satu --query");
  }
  const body: Record<string, unknown> = { queries };
  const maxSearches = one(flags, "max-searches");
  if (maxSearches !== undefined) {
    body.maxSearches = Number(maxSearches);
  }
  const maxPages = one(flags, "max-pages");
  if (maxPages !== undefined) {
    body.maxPages = Number(maxPages);
  }
  console.log(JSON.stringify(await call("POST", "/research", body), null, 2));
} else if (command === "chat-log") {
  const role = required(flags, "role");
  if (role !== "user" && role !== "assistant") {
    fail("--role harus user atau assistant");
  }
  const content = required(flags, "content");
  console.log(JSON.stringify(await call("POST", "/chat-log", { role, content }), null, 2));
} else if (command === "propose") {
  const summary = required(flags, "summary");
  const operationsRaw = required(flags, "operations");
  let operations: unknown;
  try {
    operations = JSON.parse(operationsRaw);
  } catch {
    fail("--operations harus JSON array yang valid");
  }
  if (!Array.isArray(operations)) {
    fail("--operations harus JSON array");
  }
  const body: Record<string, unknown> = {
    summary,
    patch: { operations },
  };
  const roadmapId = one(flags, "roadmap-id")?.trim();
  if (roadmapId) {
    body.roadmap_id = roadmapId;
  }
  const result = await call("POST", "/roadmap/propose", body);
  console.log(JSON.stringify(result, null, 2));
} else {
  fail(`perintah tidak dikenal: ${command}\n${USAGE}`);
}
