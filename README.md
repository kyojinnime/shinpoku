# Shinpoku

Aplikasi belajar harian personal (PWA) yang mengubah goal belajar menjadi roadmap, sesi harian, review terjadwal, dan pengingat Telegram lewat OpenClaw.

- Satu instance per orang, deploy sendiri di akun Cloudflare masing-masing (tanpa server pusat, tanpa multi-user).
- React + Vite PWA, Cloudflare Worker (Hono + TypeScript), D1, Cloudflare Access (email OTP), service token untuk OpenClaw.
- AI: OpenCode Go (OpenAI-compatible) dengan fallback otomatis; adapter Anthropic Messages tersedia.
- Tidak ada code runner, bot Telegram bawaan app, cron Worker, APK, atau pembayaran di v0.1.

Status: **fase 0 selesai** (scaffold, CI, design tokens + shell PWA). Fitur dibangun bertahap sesuai `tasks/plan.md` + `tasks/todo.md`.

## Prasyarat

- [Bun](https://bun.sh) 1.4+ (package manager & script)
- Node.js 24+ (CLI Cloudflare `cf` 1.0 tidak mendukung runtime Bun)
- Akun Cloudflare untuk deploy

Konfigurasi Cloudflare ada di `cloudflare.config.ts` (CLI `cf` 1.0, menggantikan Wrangler).

## Pengembangan lokal

```bash
bun install
cp .dev.vars.example .dev.vars   # isi nilai lokal; jangan di-commit
bun run dev                      # cf dev (Vite + Worker lokal)
```

Perintah lain:

```bash
bun run build       # typecheck + cf build
bun run test        # Vitest (Cloudflare Workers pool)
bun run lint        # Ultracite + Biome check
bun run format      # Ultracite + Biome fix
bun run typecheck   # TypeScript untuk app, worker, dan config
bun run deploy      # typecheck + cf deploy (minta konfirmasi sebelum ke akun)
bun run setup       # diisi di Task 23
```

## Struktur

```
src/client/          PWA React + Vite (tokens terang/gelap, shell, layar)
src/worker/          Cloudflare Worker (Hono)
src/shared/          tipe bersama (jika diperlukan)
public/              ikon PWA, manifest, font Satoshi
migrations/          migrasi SQL D1
tests/               Vitest (Cloudflare Workers pool)
tasks/               rencana & daftar tugas
cloudflare.config.ts konfigurasi Worker, D1, assets, secrets (cf CLI 1.0)
openclaw/            skill + cron + script OpenClaw (menyusul)
docs/                dokumentasi
```

## Lisensi

MIT — lihat `LICENSE`. Font Satoshi oleh Indian Type Foundry (Fontshare, ITF Free Font License); JetBrains Mono (SIL OFL).
