# Shinpoku

Aplikasi belajar harian personal (PWA) yang mengubah goal belajar menjadi roadmap, sesi harian, review terjadwal, dan pengingat Telegram lewat OpenClaw.

- Satu instance per orang, deploy sendiri di akun Cloudflare masing-masing (tanpa server pusat, tanpa multi-user).
- React 19 + Vite PWA, Cloudflare Worker (Hono + TypeScript), D1, Cloudflare Access (email OTP), service token untuk OpenClaw.
- AI: OpenCode Go (OpenAI-compatible) dengan fallback otomatis; adapter Anthropic Messages tersedia; key dienkripsi AES-GCM di D1.
- Riset web opsional via Tavily; tanpa key app tetap jalan dan AI tidak mengarang sumber.
- Tidak ada code runner, bot Telegram bawaan app, cron Worker, APK, atau pembayaran di v0.1.

Status: **Phase 0–6 selesai di lokal** — scaffold/CI/shell dua tema, D1 + enkripsi, Settings/provider, adapter AI + fallback + budget/usage, tes koneksi provider, riset Tavily opsional, generate roadmap + UI onboarding/Roadmap, review scheduler + sesi harian + penilaian AI + self-check + UI Today, chat streaming + tools + proposal roadmap + UI chat, endpoint integrasi OpenClaw + skill/cron/script/CLI, export JSON, header keamanan + PWA/service worker, dan `bun run setup`.

Repo GitHub public: `https://github.com/kyojinnime/shinpoku` (CI hijau). **Production aktif** di `https://shinpoku.zeniku-kyojinnime.workers.dev` di belakang Cloudflare Access (login One-time PIN untuk pemilik; service token `OpenClaw` untuk mesin) dengan D1 production `shinpoku` yang sudah dimigrasi. Data production masih kosong: setelah login OTP pertama, isi provider AI + API key di Pengaturan lalu buat goal di Onboarding. Skill OpenClaw tersalin ke `~/.openclaw/workspace/skills/shinpoku`; kredensial production untuk script OpenClaw ada di `.dev.vars.openclaw` (lokal, tidak di-commit), dan cron Telegram belum didaftarkan (butuh `chat_id` pemilik). Uji `/context` dari script OpenClaw ke URL production sudah 200; `/today` masih 404 sampai goal production dibuat.

## Fitur

- **Onboarding & roadmap**: goal → roadmap berversi dengan konsep, prasyarat, alasan, kriteria mastery, dan sumber; AI generate JSON tervalidasi (retry sekali).
- **Sesi harian**: recall review jatuh tempo (interleaved antar konsep), satu konsep baru, teach-back, umpan balik AI berbasis rubrik; jika AI gagal menilai, jawaban tersimpan dan user bisa self-check dengan rubrik.
- **Review terjadwal**: interval 1, 3, 7, 14, 30, 60 hari; gagal mengulang interval.
- **Chat in-app**: streaming SSE, konteks ringkasan bergulir + 10 pesan terakhir + potongan roadmap; tool `search_web`, `fetch_page`, `propose_roadmap_update` (maks 3 langkah tool/pesan, `search_web` maks 2/pesan).
- **Proposal roadmap**: usulan dari chat atau Telegram disimpan `pending`; Terapkan menaikkan versi roadmap, Tolak tidak mengubah apa pun.
- **Provider & budget**: multi-provider dengan prioritas + fallback, harga model bisa diedit, budget cap bulanan (peringatan 80%, blokir 100%), catat usage tiap panggilan.
- **Integrasi OpenClaw**: `/api/integration/*` dengan Bearer `INTEGRATION_TOKEN` (timing-safe) + rate limit 60/menit; chat Telegram masuk timeline dengan badge Telegram; skill, contoh cron, dan CLI di `openclaw/` — panduan di [docs/openclaw.md](docs/openclaw.md).
- **Privasi**: key API tidak pernah dikirim balik ke browser; export data JSON tanpa secret.

## Arsitektur singkat

```
Browser (PWA React + Vite) ──/api/*──▶ Cloudflare Worker (Hono)
                                           ├─ D1 (goals, roadmaps, concepts, sessions,
                                           │      review_items, chat_messages, proposals, usage, settings)
                                           ├─ AI adapter (OpenAI-compatible / Anthropic) + fallback + budget
                                           └─ Tavily (opsional) + URL guard

OpenClaw (Telegram + cron + model sendiri) ──Bearer + Access service token──▶ /api/integration/*
```

Cloudflare Access melindungi seluruh Worker di edge; OpenClaw memakai Access service token dan tetap diverifikasi Worker lewat `INTEGRATION_TOKEN`.

## Prasyarat

- [Bun](https://bun.sh) 1.4+ (package manager & script)
- Node.js 24+ (CLI Cloudflare `cf` 1.0 dan Vite; `cf` tidak mendukung runtime Bun)
- Akun Cloudflare untuk deploy (tidak dibutuhkan untuk lokal)

Konfigurasi Cloudflare ada di `cloudflare.config.ts` (CLI `cf` 1.0, menggantikan Wrangler).

## Setup lokal

```bash
bun install
bun run setup        # cek tool, buat/perbarui .dev.vars (tidak menimpa secret), migrasi D1 lokal
bun run dev          # cf dev (Vite + Worker lokal) → http://localhost:5173
```

- `bun run setup --help` menampilkan opsi. `.dev.vars` tidak pernah di-commit; nilainya di-generate acak bila belum ada.
- D1 lokal memakai state Miniflare di `.cloudflare/state`; migrasi lokal dijalankan oleh `bun run setup` / `bun run db:migrate:local` (bukan `cf d1 migrations apply --local`, yang menuntut database ID).
- Buka `http://localhost:5173`, lalu di **Pengaturan** tambahkan provider AI (preset OpenCode Go, API key, harga model) dan aktifkan. Tavily opsional.
- Belum ada goal? Buka **Onboarding** (`/onboarding`) atau `POST /api/goals`.

### Perintah

```bash
bun run dev              # dev server lokal
bun run build            # typecheck + cf build
bun run test             # Vitest (Cloudflare Workers pool)
bun run lint             # Ultracite + Biome check
bun run format           # Ultracite + Biome fix
bun run typecheck        # TypeScript app, worker, config/scripts
bun run db:migrate:local # terapkan migrasi SQL ke D1 lokal
bun run setup            # siapkan lokal (migrasi + .dev.vars)
bun run setup --deploy   # build + deploy production setelah konfirmasi interaktif
bun run deploy           # typecheck + cf deploy
```

## Deploy production

Butuh akun Cloudflare dan keputusan pemilik; tidak ada langkah di bawah yang dijalankan otomatis tanpa konfirmasi.

1. Login: `npx cf auth login`.
2. Buat database D1 bernama `shinpoku` (binding di `cloudflare.config.ts`), lalu terapkan migrasi ke database production. Cari sintaks terbaru CLI: `npx cf cli search "create d1 database"`, `npx cf cli search "apply d1 migrations"`, dan cek `--help` tiap perintah.
3. Isi Worker secret `APP_SECRET` dan `INTEGRATION_TOKEN` (nilai acak panjang, jangan di-commit). Cari perintahnya: `npx cf cli search "set worker secret"` (`cf workers secrets update`).
4. Ubah `APP_URL` di `cloudflare.config.ts` ke URL `https://shinpoku.<subdomain>.workers.dev` (atau domain custom).
5. Deploy: `bun run setup --deploy` lalu ketik `ya` (atau `bun run deploy`).
6. **Cloudflare Access**: buat aplikasi Access untuk URL Worker, policy allow hanya email pemilik (email OTP), lalu buat service token untuk OpenClaw (`npx cf cli search "access service token"` → `cf zero-trust access service-tokens create`). Pastikan policy/service token mengizinkan akses ke Worker.
7. Verifikasi: buka URL `workers.dev` → harus diminta login Access; setelah login alur utama jalan. Uji `/api/integration/context` dengan service token Access + `Authorization: Bearer <INTEGRATION_TOKEN>`.
8. Pasang skill OpenClaw & cron di mesin pemilik: lihat [docs/openclaw.md](docs/openclaw.md).

## OpenClaw

OpenClaw memegang Telegram, cron pengingat, dan chat Telegram; Shinpoku menyediakan endpoint, skill, script, dan contoh cron. Ringkasan:

- Endpoint: `GET /context`, `GET /today`, `POST /research`, `POST /chat-log`, `POST /roadmap/propose`.
- Script: `openclaw/skills/shinpoku/scripts/shinpoku.ts` (perintah `context`, `today`, `remind`, `research`, `chat-log`, `propose`).
- Skill: `openclaw/skills/shinpoku/SKILL.md`; cron: `openclaw/cron/reminders.example.yaml`.
- Detail env, pemasangan, dan uji lokal: [docs/openclaw.md](docs/openclaw.md).

## Biaya & privasi

- **Budget**: cap bulanan default $5 (bisa diubah di Pengaturan), peringatan di 80%, panggilan AI diblokir di 100%. Setiap panggilan AI tercatat di `usage_records` (token + estimasi biaya berdasarkan harga model di provider).
- **OpenCode Go**: jika memakai langganan Go, biaya tambahan app $0 tetapi limit Go dibagi dengan OpenClaw. Fallback otomatis ke provider aktif lain dengan prioritas berikutnya bila provider gagal.
- **Tavily**: gratis 1.000 credit/bulan; tanpa key riset web `available:false` dan AI diminta jujur tidak punya akses web.
- **Privasi**: API key AI dan key Tavily dienkripsi AES-GCM (kunci turunan `APP_SECRET`) di D1, tidak pernah dikirim ke browser; export `/api/export` mengecualikan ciphertext, key, token, dan secret.

## Troubleshooting

- **`bun run dev` gagal / port terpakai**: hentikan proses lama di port 5173, lalu jalankan ulang. Di Windows, cek `Get-NetTCPConnection -LocalPort 5173`.
- **D1 lokal kosong / `no such table`**: jalankan `bun run dev` sekali agar state Miniflare terbentuk, hentikan, lalu `bun run db:migrate:local`.
- **`cf` tidak jalan di Bun**: pakai `npx cf ...` atau script `bun run ...` yang memanggil `cf` lewat Node.
- **HTTP 401 di `/api/integration/*`**: periksa `INTEGRATION_TOKEN`; di production pastikan header `CF-Access-Client-Id` dan `CF-Access-Client-Secret` ikut dikirim.
- **HTTP 429**: rate limit endpoint (integrasi 60/menit, chat 30/menit); tunggu sesuai `Retry-After`.
- **Chat menjawab tanpa riset**: isi Tavily API key di Pengaturan; tanpa itu tool `search_web` mengembalikan `available:false`.
- **Budget penuh**: panggilan AI diblokir sampai bulan berikutnya (zona waktu di Pengaturan) atau budget dinaikkan.

## Struktur

```
src/client/          PWA React + Vite (tokens terang/gelap, shell, layar)
src/worker/          Cloudflare Worker (Hono), adapters, services, routes, middleware
src/shared/          tipe bersama
public/              ikon PWA, manifest, font Satoshi, service worker, _headers, theme-init.js
migrations/          migrasi SQL D1
tests/               Vitest (Cloudflare Workers pool)
scripts/             setup.ts, migrate-local.ts
openclaw/            skill + cron + script OpenClaw
docs/                dokumentasi (openclaw.md)
tasks/               rencana & daftar tugas
cloudflare.config.ts konfigurasi Worker, D1, assets, secrets (cf CLI 1.0)
```

## Lisensi

MIT — lihat `LICENSE`. Font Satoshi oleh Indian Type Foundry (Fontshare, ITF Free Font License); JetBrains Mono (SIL OFL).
