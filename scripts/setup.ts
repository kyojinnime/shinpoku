import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log(`Pemakaian: bun run setup [--local | --deploy]

  --local   (default) siapkan runtime lokal: cek versi tool, buat/perbarui
            .dev.vars tanpa menimpa secret yang ada, lalu terapkan migrasi D1 lokal.
  --deploy  setelah konfirmasi interaktif, jalankan build + deploy Worker.
            Langkah D1, secret, Access, dan OpenClaw production dijelaskan di README.

Tidak ada secret asli yang ditulis ke file yang di-commit.`);
  process.exit(0);
}

const root = process.cwd();
const deployMode = args.includes("--deploy");
const LINE_BREAK = /\r?\n/u;
const DEV_VARS_PATH = path.join(root, ".dev.vars");
const EXAMPLE_PATH = path.join(root, ".dev.vars.example");

function run(
  command: string,
  commandArgs: string[],
  options: { label: string; timeout?: number } = { label: command }
): { ok: boolean; output: string } {
  const result = spawnSync(command, commandArgs, {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
    timeout: options.timeout ?? 30_000,
  });
  return {
    ok: result.status === 0,
    output: `${result.stdout ?? ""}${result.stderr ?? ""}`.trim(),
  };
}

function printVersions(): void {
  console.log("== Cek tool ==");
  const bunVersion =
    process.versions.bun ?? "tidak terdeteksi (jalankan lewat `bun run setup`)";
  console.log(`- bun: ${bunVersion}`);
  console.log(`- node: ${process.versions.node} (disarankan 24+)`);
  const cf = run("npx", ["--no-install", "cf", "--version"], {
    label: "cf",
    timeout: 15_000,
  });
  console.log(
    cf.ok
      ? `- cf: ${cf.output.split("\n")[0] || "tersedia"}`
      : "- cf: belum terpasang (jalankan `bun install`; CLI cf butuh Node, bukan Bun)"
  );
  const gh = run("gh", ["--version"], { label: "gh", timeout: 10_000 });
  console.log(
    gh.ok
      ? "- gh: tersedia"
      : "- gh: opsional, tidak terdeteksi (dipakai hanya untuk repo GitHub)"
  );
}

const DEV_KEYS = [
  "APP_SECRET",
  "INTEGRATION_TOKEN",
  "APP_URL",
  "ENVIRONMENT",
] as const;

function parseEnv(content: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of content.split(LINE_BREAK)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const eq = trimmed.indexOf("=");
    if (eq <= 0) {
      continue;
    }
    map.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
  }
  return map;
}

function ensureDevVars(): void {
  console.log("\n== .dev.vars ==");
  const existed = existsSync(DEV_VARS_PATH);
  const existing = existed
    ? parseEnv(readFileSync(DEV_VARS_PATH, "utf8"))
    : new Map<string, string>();
  const defaults: Record<(typeof DEV_KEYS)[number], () => string> = {
    APP_SECRET: () => randomBytes(32).toString("base64url"),
    INTEGRATION_TOKEN: () => randomBytes(24).toString("base64url"),
    APP_URL: () => "http://localhost:5173",
    ENVIRONMENT: () => "development",
  };
  const merged = new Map(existing);
  let changed = false;
  for (const key of DEV_KEYS) {
    const current = existing.get(key);
    if (!current) {
      merged.set(key, defaults[key]());
      changed = true;
    }
  }
  if (!changed && existed) {
    console.log("- .dev.vars sudah lengkap; secret yang ada TIDAK ditimpa.");
    return;
  }
  const body = [
    "# Nilai lokal — JANGAN di-commit.",
    ...DEV_KEYS.map((key) => `${key}=${merged.get(key) ?? ""}`),
    "",
  ].join("\n");
  writeFileSync(DEV_VARS_PATH, body, "utf8");
  console.log(
    existed
      ? "- .dev.vars diperbarui: hanya key yang kosong/hilang yang diisi."
      : "- .dev.vars dibuat dengan APP_SECRET & INTEGRATION_TOKEN acak."
  );
  console.log(
    "- Lihat nilainya secara lokal bila perlu; jangan bagikan atau commit."
  );
  if (!existsSync(EXAMPLE_PATH)) {
    writeFileSync(
      EXAMPLE_PATH,
      "APP_SECRET=ganti-dengan-string-acak-panjang\nINTEGRATION_TOKEN=ganti-dengan-token-acak-panjang\nAPP_URL=http://localhost:5173\nENVIRONMENT=development\n",
      "utf8"
    );
    console.log("- .dev.vars.example dibuat ulang.");
  }
}

function runLocalMigrations(): void {
  console.log("\n== Migrasi D1 lokal ==");
  const result = run("bun", ["scripts/migrate-local.ts"], { label: "migrasi" });
  if (result.ok) {
    const lines = result.output.split(LINE_BREAK).filter(Boolean);
    console.log(`- ${lines.at(-1) ?? "Migrasi lokal selesai."}`);
    if (lines.length > 1) {
      for (const line of lines.slice(0, -1)) {
        console.log(`  ${line}`);
      }
    }
    return;
  }
  console.log(
    "- State D1 lokal belum ada. Jalankan `bun run dev` sekali, hentikan, lalu `bun run db:migrate:local` (atau `bun run setup` lagi)."
  );
}

function printNextSteps(): void {
  console.log("\n== Langkah berikutnya (lokal) ==");
  console.log("1. bun run dev");
  console.log(
    "2. Buka http://localhost:5173, isi provider AI & API key di Pengaturan."
  );
  console.log(
    "3. Uji OpenClaw lokal: lihat docs/openclaw.md (SHINPOKU_URL + INTEGRATION_TOKEN dari .dev.vars)."
  );
  console.log("\n== Checklist production (jalankan sendiri saat siap) ==");
  console.log("- Login: `npx cf auth login`.");
  console.log(
    '- Buat D1 `shinpoku` (lihat `cf cli search "create d1 database"`), lalu terapkan migrasi.'
  );
  console.log(
    "- Isi Worker secret `APP_SECRET` dan `INTEGRATION_TOKEN` (jangan commit)."
  );
  console.log("- Set `APP_URL` production di cloudflare.config.ts.");
  console.log(
    "- Aktifkan Cloudflare Access (email OTP) + service token untuk OpenClaw."
  );
  console.log(
    "- Deploy: `bun run setup --deploy` (akan meminta konfirmasi). Detail di README."
  );
}

async function confirm(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) {
    console.error("Mode --deploy butuh terminal interaktif untuk konfirmasi.");
    return false;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(question)).trim().toLowerCase();
  rl.close();
  return answer === "ya" || answer === "y";
}

async function main(): Promise<void> {
  printVersions();
  ensureDevVars();
  runLocalMigrations();

  if (deployMode) {
    console.log("\n== Deploy production ==");
    console.log(
      "Pastikan D1 production, Worker secrets (APP_SECRET, INTEGRATION_TOKEN), APP_URL, dan Cloudflare Access sudah disiapkan (lihat README)."
    );
    const yes = await confirm(
      "Ketik `ya` untuk build + deploy ke akun Cloudflare: "
    );
    if (!yes) {
      console.log("Deploy dibatalkan. Tidak ada perubahan yang dikirim.");
      process.exit(1);
    }
    const result = run("bun", ["run", "deploy"], { label: "deploy" });
    console.log(result.output);
    if (!result.ok) {
      console.error("Deploy gagal. Periksa output di atas.");
      process.exit(1);
    }
    console.log("Deploy selesai. Lanjutkan smoke test & setup Access.");
    return;
  }

  printNextSteps();
}

await main();
