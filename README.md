# Shinpoku

Aplikasi belajar harian personal (PWA) yang mengubah goal belajar menjadi roadmap, sesi harian, review terjadwal, dan pengingat Telegram lewat OpenClaw.

- Satu instance per orang, deploy sendiri di akun Cloudflare masing-masing (tanpa server pusat, tanpa multi-user).
- React + Vite PWA, Cloudflare Worker (Hono + TypeScript), D1, Cloudflare Access (email OTP), service token untuk OpenClaw.
- AI: OpenCode Go (OpenAI-compatible) dengan fallback otomatis; adapter Anthropic Messages tersedia.
- Tidak ada code runner, bot Telegram bawaan app, cron Worker, APK, atau pembayaran di v0.1.

Status: **Phase 0–4 selesai** (scaffold/CI/shell, D1 + enkripsi, Settings/provider, adapter AI + fallback + budget/usage, tes koneksi OpenCode Go, riset Tavily opsional, generate roadmap + UI onboarding/Roadmap, review scheduler + sesi harian + penilaian AI + self-check + UI Today/session flow, chat streaming + tools + proposal roadmap + UI chat). Berikutnya: integrasi OpenClaw (Task 19–20), polish/rilis (Task 21–24).

Catatan D1 lokal setelah verifikasi: goal contoh 6 konsep (roadmap **v2**, konsep #1 `learning`), sesi 23 Des selesai, riwayat chat app tersimpan, belum ada proposal pending (sudah diterapkan).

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

D1 lokal (state Miniflare di `.cloudflare/state`): jalankan `bun run dev` sekali agar state terbentuk, hentikan, lalu `bun run db:migrate:local`, kemudian `bun run dev` lagi. (`cf d1 migrations apply --local` butuh database ID, sedangkan binding lokal memakai nama.)

Perintah lain:

```bash
bun run build       # typecheck + cf build
bun run test        # Vitest (Cloudflare Workers pool)
bun run lint        # Ultracite + Biome check
bun run format      # Ultracite + Biome fix
bun run typecheck   # TypeScript untuk app, worker, dan config
bun run db:migrate:local  # terapkan migrasi SQL ke D1 lokal (dev)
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
openclaw/            skill + cron + script OpenClaw (lihat docs/openclaw.md)
docs/                dokumentasi (integrasi OpenClaw, dll.)
```

## Lisensi

MIT — lihat `LICENSE`. Font Satoshi oleh Indian Type Foundry (Fontshare, ITF Free Font License); JetBrains Mono (SIL OFL).
