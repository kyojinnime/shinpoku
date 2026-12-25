# Implementation Plan: Shinpoku v0.1

## Overview

Aplikasi belajar harian personal (single-tenant) sebagai PWA React + Vite yang dilayani Cloudflare Worker (Hono + TypeScript) dengan D1. Login pemilik lewat Cloudflare Access (email OTP); OpenClaw memanggil endpoint integrasi dengan Bearer token. AI memakai OpenCode Go (OpenAI-compatible) dengan fallback otomatis ke provider lain yang key-nya terisi; dua adapter: OpenAI-compatible dan Anthropic Messages. v0.1 mencakup goal → roadmap, sesi harian sparse (recall → konsep → teach-back → umpan balik AI → jadwalkan review), chat in-app + Telegram via OpenClaw, pengaturan provider, dashboard token/biaya, budget cap lokal, export JSON, dan skill/contoh cron OpenClaw.

## Architecture Decisions

- **Satu Worker + static assets** lewat `@cloudflare/vite-plugin`: Worker Hono menangani `/api/*` (run_worker_first), aset PWA dari `dist/client` dengan SPA fallback. Tanpa domain, `*.workers.dev`.
- **Tanpa ORM**: migrasi SQL D1 di `migrations/`, query lewat helper tipis di `src/worker/db.ts`.
- **Provider AI sebagai baris tabel `ai_providers`** (bukan satu JSON di settings) supaya fallback otomatis per prioritas mudah: kolom `protocol` (`openai` | `anthropic`), `base_url`, `model`, `api_key_enc`, `price_in`, `price_out`, `enabled`, `priority`. Tabel `settings` key-value untuk `active_provider_id`, `budget_cap_usd`, `tavily_key_enc`, `timezone`.
- **Enkripsi**: AES-GCM 256, kunci diturunkan dari `APP_SECRET` (HKDF-SHA-256). Format `v1.<iv_b64>.<ct_b64>`. API key hanya pernah dikembalikan tersamar (`••••abcd`).
- **Biaya dalam micro-USD integer** (`cost_micros = round(token_in * price_in + token_out * price_out)`) menghindari galat floating point; budget cap disimpan USD dan dibandingkan dalam micro-USD. Bulan dihitung dengan `timezone` dari settings.
- **Auth**: Cloudflare Access di edge untuk semua route; middleware Worker menolak `/api/*` (non-integrasi) di production bila header `Cf-Access-Authenticated-User-Email` tidak ada. Dev/test bypass. `/api/integration/*` wajib `Authorization: Bearer <INTEGRATION_TOKEN>` (perbandingan timing-safe) + rate limit per isolate.
- **Tavily opsional**: tanpa key, `/api/research` dan tool `search_web` mengembalikan `{ available: false }`; AI diberi tahu tidak ada akses web.
- **Learning engine murni** di `src/worker/lib/review.ts` (interval 1,3,7,14,30,60 hari; lulus naik satu tingkat, gagal reset 1 hari) — tanpa ketergantungan I/O, mudah dites.
- **Sesi lazy**: dibuat saat `GET /api/today` dipanggil; hari terlewat tidak di-generate ulang.
- **Semua perubahan roadmap lewat `roadmap_proposals` yang di-approve pemilik** (termasuk dari chat/OpenClaw); tidak ada auto-apply di v0.1 (lebih aman dan sederhana; bisa ditambah nanti).
- **Streaming**: chat & sesi memakai SSE dari Worker; langkah tool chat dijalankan non-stream (maks 3 langkah) lalu jawaban akhir di-stream. Usage dicatat per panggilan model; jika provider tidak mengembalikan usage saat streaming, estimasi dari panjang teks.
- **Frontend**: React 19 + Vite + `vite-plugin-pwa` (precache aset statis saja; `/api/*` dan halaman Access tidak pernah di-cache), React Router library mode, fetch + hook ringan (tanpa state library). Token CSS semantik dengan `[data-theme="light"|"dark"]`, Satoshi + JetBrains Mono via Fontsource.
- **Kualitas**: Ultracite + Biome (`bun run lint`, `bun run format`), `tsc --noEmit`, Vitest + `@cloudflare/vitest-pool-workers` (D1 lokal per test), build Vite, CI GitHub Actions. E2E/verifikasi visual pakai `agent-browser`.
- **Tooling Cloudflare: `cf` CLI 1.0 + `cloudflare.config.ts`** (menggantikan Wrangler; `@cloudflare/vite-plugin` 2.x tidak membaca `wrangler.jsonc`). `cf` butuh Node.js; script tetap `bun run`.
- **Setup**: `bun run setup` (dan `npm run setup`) menjalankan `scripts/setup.ts`: cek login `cf`, buat D1, migrasi, generate `APP_SECRET` + `INTEGRATION_TOKEN` (ke `.dev.vars` lokal atau secret `cf`), build, deploy, lalu cetak langkah Access & OpenClaw. Tidak pernah menulis secret ke file yang di-commit.

## Task List

Task detail (acceptance criteria + verifikasi) ada di `tasks/todo.md`.

### Phase 0 — Fondasi repo & UI shell

- [x] Task 1: Scaffold proyek (Bun + Vite + React + Hono Worker + `cf` CLI 1.0 / `cloudflare.config.ts` + CSS tokens, Ultracite/Biome, lisensi MIT, README awal)
- [x] Task 2: CI GitHub Actions (install, lint, typecheck, test, build)
- [x] Task 3: Design tokens dua mode + PWA shell + font + ikon 進歩

**Checkpoint A:** lint, typecheck, test, build hijau; shell tampil di terang & gelap (agent-browser), tanpa error console.
- [x] Otomatis: semua command hijau + verifikasi browser selesai
- [ ] Review manusia sebelum lanjut Phase 1

### Phase 1 — Data, Settings, AI, Budget

- [x] Task 4: Migrasi D1 awal (semua tabel + index) + helper DB + tes migrasi
- [x] Task 5: Modul kripto AES-GCM + timing-safe compare + tes
- [x] Task 6: API & UI Settings (provider CRUD, key terenkripsi tersamar, preset, harga, budget, timezone)
- [x] Task 7: Adapter OpenAI-compatible (stream & non-stream, usage, error) + tes
- [x] Task 8: Adapter Anthropic Messages (stream & non-stream, usage, error) + tes
- [x] Task 9: Router AI + fallback otomatis + budget guard + pencatatan usage + endpoint/UI usage
- [x] Task 10: Endpoint tes koneksi provider + tes manual dengan key OpenCode Go

**Checkpoint B:** tes hijau; tes koneksi OpenCode Go berhasil (model `deepseek-v4.1-flash`); usage tercatat; budget 80%/100% teruji.

### Phase 2 — Riset & roadmap

- [x] Task 11: Layanan riset Tavily + fetch halaman (SSRF guard, truncation, caps) + graceful tanpa key
- [x] Task 12: Generate goal + roadmap (JSON tervalidasi zod, retry sekali, simpan konsep/prasyarat/sumber)
- [x] Task 13: UI onboarding goal (satu layar 4 isian) + halaman Roadmap

**Checkpoint C:** buat goal → roadmap muncul dengan prasyarat/alasan/kriteria/sumber (jika riset aktif); alur tanpa Tavily tetap jalan.

### Phase 3 — Sesi harian & review

- [x] Task 14: Review scheduler murni + tes (lulus/gagal, lapses, kategori)
- [x] Task 15: API today + pembuatan sesi lazy + penilaian AI (rubrik 1–4) + self-check fallback + update review/mastery
- [x] Task 16: UI Today & alur sesi (recall → konsep → teach-back → umpan balik → jadwal) responsif

**Checkpoint D:** sesi lengkap jalan end-to-end di lokal dengan data seed; skor ≥3 menaikkan interval, <3 reset ke 1 hari; teach-back lulus menandai mastery + menjadwalkan review + membuka konsep berikutnya.

### Phase 4 — Chat & proposal

- [x] Task 17: Backend chat streaming + ringkasan bergulir + 10 pesan terakhir + tools (`search_web`, `fetch_page`, `propose_roadmap_update`)
- [x] Task 18: API proposal roadmap (approve/reject) + UI chat timeline gabungan (badge Telegram) + kartu proposal

**Checkpoint E:** chat dengan tool bekerja, proposal bisa di-approve dan roadmap berubah; tanpa Tavily chat jujur tidak punya akses web.

### Phase 5 — Integrasi OpenClaw

- [x] Task 19: Endpoint `/api/integration/*` (context, today, research, chat-log, roadmap/propose) + auth Bearer + rate limit + tes
- [x] Task 20: Skill OpenClaw + contoh cron + script (context/today/research/chat-log/propose/remind) + dokumentasi env (`docs/openclaw.md`)

**Checkpoint F:** script integrasi dites terhadap dev Worker dengan token lokal (401 tanpa token, 200 dengan token); `remind` + `research` terverifikasi; review human sebelum rilis.

### Phase 6 — Polish, export, setup, rilis

- [x] Task 21: Export JSON (tanpa secret) + tombol di Settings + tes
- [x] Task 22: Keamanan & PWA polish (header keamanan/CSP + `_headers`, rate limit chat 30/menit, service worker aset statis + offline shell, fokus/reduced-motion/aria-live, meta PWA, `theme-init.js`; audit axe otomatis belum)
- [x] Task 23: Setup script `bun run setup`, README lengkap, `.dev.vars.example`, `docs/openclaw.md` (Access & OpenClaw)
- [x] Task 24: Verifikasi akhir — gate lokal + CI GitHub hijau, repo public `kyojinnime/shinpoku`, deploy Worker + D1 production, Cloudflare Access (OTP email + service token OpenClaw), smoke test production via service token, script OpenClaw `context` ke production 200; sisa: login OTP + isi provider/goal production oleh pemilik, daftar cron Telegram (`chat_id`), uji `/today` OpenClaw

**Checkpoint G (rilis):** CI hijau di GitHub, URL `workers.dev` terlindungi Access, integrasi OpenClaw dites pemilik, README akurat.

## Phase 7 — Upgrade learning engine: belajar dulu, baru diuji

**Keputusan kunci (hasil grilling):**
- `Mastered` = teach-back lulus **dan** aplikasi lulus (skor ≥3/4). Review pertama H+1.
- Mini-lesson AI lazy per Concept, tersimpan di `concept_lessons`, fallback jujur bertanda dan dicoba upgrade pada sesi berikutnya; sumber hanya dari `concept_sources`.
- Re-teach memakai output grader yang sama (`explanation` + `next_step`), tanpa panggilan AI tambahan.
- Gagal teach-back 2× → `learning`, varian lesson baru besok. Gagal aplikasi saja → bukti teach-back disimpan; besok ringkasan + tugas aplikasi baru berulang.
- Review berotasi `recall`/`application` mengikuti interval; prompt dari lesson, fallback item lama.
- Self-check tetap dapat memenuhi gerbang mastery; quick check tidak berskor.
- “Tanya tutor” membawa snapshot konteks sementara di `sessionStorage`, dikirim sebagai `context` opsional ke chat.

- [x] Task 25: Migrasi aditif `0002_learning_engine.sql` (`objective`, `concept_lessons`, `review_items.kind`, `feedback_detail`, purpose `lesson`) + data lama aman
- [x] Task 26: Skema lesson zod + validasi sumber + fallback + upgrade + invalidasi cache oleh proposal
- [x] Task 27: Engine sesi baru (quick check, teach-back retry, aplikasi, mastery dua gerbang, lanjutan app-only) + rotasi review
- [x] Task 28: Feedback terstruktur + prompt baru + grader + konteks tutor chat + export `concept_lessons`
- [x] Task 29: UI lesson/quick check/feedback/retry/recap/tutor context + tes Vitest + E2E provider nyata + dokumentasi

**Checkpoint H:** tes, lint, typecheck, build hijau; E2E lokal satu sesi penuh dengan AI nyata (lesson → quick check → teach-back → aplikasi → mastered + review H+1), konsol bersih, dua tema, 390px tanpa overflow. **Production:** migrasi D1 `0002_learning_engine.sql` diterapkan, Worker `shinpoku` di-deploy (version `0e26e3a9-29a0-4c58-8546-9f60fcf01a81`), smoke test Access 302/200, export 200 tanpa secret + `concept_lessons`, integrasi `/context` 401/200 dan `/today` 200.

## Phase 8 — Sumber referensi: riset per Concept, video YouTube, sumber chat (Ronde 5)

**Keputusan kunci (hasil grilling):**
- Riset per Concept lazy sekali saat mini-lesson pertama dibuat (`concepts.researched_at`), 1 query artikel (judul + objective, maks 3 halaman) + 1 query video; video YouTube diverifikasi via oEmbed dan hanya referensi tontonan (tidak dikutip ke lesson).
- Sumber divalidasi terhadap `concept_sources` (maks 5 unik, quote ≤600); feedback penilaian membawa sumber Concept; chat menyimpan sumber nyata dari tool `search_web` di `chat_messages.sources` (maks 5 unik, bukan dari teks AI).
- `SourceList` dipakai di lesson, feedback, chat (selalu tampil untuk balasan asisten), dan Roadmap; migrasi `0003_reference_sources.sql` aditif.
- Wrap-up: docs disinkronkan, E2E AI + Tavily nyata (goal lokal + onboarding goal baru Python dasar + chat `search_web`), commit kode+tes lalu commit docs, deploy production (migrasi 0003 → Worker → smoke test), lalu commit docs production.

- [x] Task 30: Migrasi `0003_reference_sources.sql` + `concepts.researched_at` + `sources.kind` + `chat_messages.sources` + tes
- [x] Task 31: Riset per Concept + verifikasi video YouTube via oEmbed + batas halaman + dedupe sumber + tes
- [x] Task 32: Sumber Concept di lesson & validasi kutipan + aturan video di prompt + sumber feedback/review + tes
- [x] Task 33: Sumber chat dari tool `search_web` (maks 5 unik, disimpan + riwayat) + prompt aturan sumber + tes
- [x] Task 34: UI `SourceList` di lesson, feedback, chat, Roadmap + dokumentasi (README, brief, plan, todo, glossary)
- [x] Task 35: Verifikasi lokal: gate (`lint`, `typecheck`, `test`, `build`) + E2E browser AI + Tavily nyata (goal lokal, onboarding Python dasar, chat `search_web`; dua tema, 390px, konsol bersih)
- [x] Task 36: Deploy production: migrasi `0003_reference_sources.sql`, deploy Worker, smoke test production, catat versi + status

**Checkpoint I:** gate hijau, E2E lokal nyata lulus (sumber artikel/video/chat tampil, "Sumber tidak tersedia" jujur saat kosong), commit + push ke GitHub (CI hijau), migrasi `0003_reference_sources.sql` + Worker production aktif, smoke test production lolos, status dicatat di README/brief/todo. **Production (24 Des 2026):** migrasi `0003_reference_sources.sql` diterapkan, Worker version `2f01995b-80a2-4f96-9fb8-fa0c1485ad86`, smoke test Access 302/200, export 200 + `concept_lessons` tanpa secret, integrasi `context` 401/200, `today` 200, `research` 200 `available:true`.

## Phase 9 — Perbaikan ID konsep proposal + backlog keamanan (25 Des 2026)

**Keputusan kunci (hasil grilling):**
- UUID ketat: prompt chat menampilkan `(id: <uuid>)` per Concept + aturan wajib UUID (bukan nomor urut), schema tool dipertegas, tanpa fallback posisi.
- Cakupan chat + OpenClaw: `GET /api/integration/context` menambah `concepts[]` (`id`, `position`, `status`, `title`); `SKILL.md`/`docs/openclaw.md` disinkronkan.
- Validasi patch di `createProposal()` memakai planner yang sama dengan apply; tool chat mengembalikan error yang menyebut UUID tanpa menyimpan proposal; `POST /api/integration/roadmap/propose` mengembalikan 400; proposal pending lama berangka tetap ditolak (pemilik tolak lalu usul ulang).
- Temuan audit keamanan dicatat di `docs/security-backlog.md` dan ditautkan dari README/todo; tidak ada perbaikan keamanan di fase ini.

- [x] Task 37: Konteks UUID chat + integration `concepts[]`, validasi proposal saat dibuat, error jelas, tes Vitest
- [x] Task 38: Smoke chat nyata lokal (AI memakai UUID, proposal dibuat & diterapkan), dokumen/backlog, commit/push, deploy production tanpa migrasi schema

**Checkpoint J:** gate hijau, tes baru lulus, smoke nyata chat→proposal→approve berhasil dengan UUID, `docs/security-backlog.md` tercatat, commit + push + CI hijau, Worker production baru aktif tanpa migrasi schema. **Production (25 Des 2026):** Worker version `4e19f1fb-97a2-46a7-a9e6-2815bce49e4d`; smoke test Access 302/200, export 200 tanpa secret, integrasi `context` 401/200 dengan `concepts[]` 6 konsep ber-UUID, `POST /api/integration/roadmap/propose` dengan `after_concept_id: "1"` ditolak 400 dan jumlah `roadmap_proposals` tidak berubah, `today` 200; tidak ada migrasi schema.

## Phase 10 — Multi-roadmap harian (maks 3 aktif) (25 Des 2026)

**Keputusan kunci (hasil grilling):**
- Maksimal 3 **Roadmap Aktif**, masing-masing tetap 1 sesi/hari; goal ke-4 ditolak `409 active_roadmap_limit` dengan pesan "Selesaikan atau arsipkan salah satu roadmap dulu."; roadmap baru otomatis menjadi **Roadmap Terpilih**.
- Status selesai/arsip dibedakan lewat kolom aditif `roadmaps.finished_reason` (`completed` | `manual`) tanpa rebuild tabel; `goals.status`/`roadmaps.status` tetap `active` | `archived`. Migrasi `0004_multi_roadmap.sql` aditif.
- Kontrak API: `GET /api/roadmaps` → `{ selectedRoadmapId, active[], finished[] }`; `GET /api/roadmap?roadmapId=`; `POST /api/roadmaps/:id/select`; `POST /api/roadmaps/:id/archive`; `GET /api/today` → `{ localDate, roadmaps: [{ goal, roadmap, progress, session }] }`; aksi sesi menerima `roadmapId` opsional (fallback roadmap terpilih). Roadmap/halaman tanpa roadmap aktif → 404 + empty state.
- Jika roadmap terpilih selesai/diarsipkan, pilihan fallback otomatis ke roadmap aktif terbaru; `null` bila tidak ada. Roadmap selesai/arsip keluar dari Today, review-nya berhenti ditagih, data tetap tersimpan dan ikut export; proposal pending otomatis ditolak dan approve/create untuk roadmap non-aktif ditolak.
- Chat mengikuti roadmap terpilih; topik baru (“mau belajar X”) ditanya dulu “Gabung roadmap yang ada atau buat roadmap baru?”; pilihan buat baru memakai tool `open_onboarding` (mengisi `/onboarding?outcome=...`) hanya bila slot < 3; proposal chat menarget roadmap terpilih; OpenClaw `POST /roadmap/propose` menerima `roadmap_id` opsional (fallback roadmap terpilih).
- OpenClaw `/context` & `/today` aditif: field lama untuk roadmap terpilih + `selectedRoadmapId` + `roadmaps[]` semua roadmap aktif (maks 3) beserta concepts/currentConcept/dueReviews/progress/sesi masing-masing; `remind` mencetak satu blok per roadmap aktif dipisah baris kosong (atau "Belum ada roadmap aktif.").

- [x] Task 39: Migrasi `0004_multi_roadmap.sql` + layanan roadmap multi (limit 3, terpilih/fallback, arsip manual, auto-selesai saat semua Concept mastered, reject proposal pending) + route `/api/roadmaps`, `/api/roadmap?roadmapId=`, sesi `roadmapId` + tes
- [x] Task 40: Today semua roadmap aktif (kartu sesi bebas dipilih) + SessionFlow/lesson `roadmapId` + halaman Roadmap (switcher, terpilih, konfirmasi arsip, bagian Selesai) + Onboarding outcome dari Chat + api client + CSS responsif
- [x] Task 41: Chat multi-roadmap: prompt semua roadmap aktif + aturan tanya gabung/buat baru, tool `open_onboarding` + event `done.onboardingOutcome`, proposal target roadmap terpilih, navigasi Chat→Onboarding + tes
- [x] Task 42: Integrasi OpenClaw `context`/`today` `roadmaps[]` + `roadmap_id` proposal + script `remind` blok per roadmap & `propose --roadmap-id` + `SKILL.md` + `docs/openclaw.md` + tes
- [x] Task 43: Verifikasi lokal (`lint`, `typecheck`, `test`, `build`), migrasi D1 lokal `0004`, e2e `agent-browser` (3 kartu Today & pilih bebas, switcher + Selesai, chat tanya gabung/buat baru, goal ke-4 ditolak, arsip manual, selesai otomatis, OpenClaw context/today), README/GLOSSARY/tasks
- [x] Task 44: Konfirmasi pemilik lalu terapkan migrasi `0004_multi_roadmap.sql` + deploy Worker multi-roadmap ke production, sinkronkan `~/.openclaw/workspace/skills/shinpoku/SKILL.md` + script, smoke test production (dijalankan 25 Des 2026; Worker version `0d1db007-134f-4e66-aa1e-ea7a248d9bf4`; migrasi production applied; smoke test lolos)
- [x] Task 45: Hardening output goal AI — `ROADMAP_MAX_TOKENS=6144`, aturan prompt sumber unik per Concept, dedupe URL sumber duplikat dalam satu Concept sebelum validasi semantik + tes; verifikasi nyata UI lokal goal Rust berhasil (5 Concept, auto-select, Today 3 kartu); deploy production Worker `aa10b151-46a5-4a63-afbe-1c0f81877168` + smoke test lolos
- [x] Task 46: Registrasi cron pengingat OpenClaw `shinpoku-reminder` (`0 7 * * *`, `Asia/Jakarta`, target Telegram owner, command `bun .../shinpoku.ts remind`, `--announce`) + uji `openclaw automations run` → sukses terkirim Telegram

**Checkpoint K:** gate lokal hijau (lint 110 file, typecheck, 21 file / 157 tes, build); D1 lokal sudah migrasi `0004`; e2e browser lulus untuk alur multi-roadmap; D1 production dicek (1 goal aktif, 0 arsip, migrasi `0001`–`0003`) tanpa arsip paksa; **production sudah dimigrasi `0004_multi_roadmap.sql` dan Worker `0d1db007` lalu `aa10b151-46a5-4a63-afbe-1c0f81877168` aktif**; smoke test production lolos (Access 302/200, export 200 `no-store` tanpa secret + `finished_reason`, `/api/roadmaps` active 1, integration `context`/`today` 401/200 dengan `roadmaps[]`, propose target invalid 404 tanpa proposal pending, script OpenClaw context/today/remind berhasil); buat goal baru via UI + AI nyata lokal berhasil setelah hardening; cron `shinpoku-reminder` terdaftar & teruji kirim.

## Risks and Mitigations

| Risiko                                                           | Dampak        | Mitigasi                                                                                           |
| ---------------------------------------------------------------- | ------------- | -------------------------------------------------------------------------------------------------- |
| OpenCode Go API menolak/limit untuk app non-coding-agent         | Tinggi        | Tes di Task 10 (awal); adapter generik + fallback otomatis; User-Agent sendiri & session ID stabil |
| Format JSON AI tidak valid (roadmap/penilaian)                   | Sedang        | Validasi zod + retry sekali + pesan error jelas; self-check manual untuk penilaian                 |
| Streaming tidak mengembalikan usage                              | Sedang        | Estimasi token dari panjang teks, tandai `estimated`; non-stream pakai usage aktual                |
| Cloudflare Access setup manual di dashboard                      | Sedang        | Setup script cetak langkah + URL langsung; dites di checkpoint rilis dengan konfirmasi user        |
| Versi OpenClaw berubah (terpasang 2026.12.16, update 2026.12.18) | Sedang        | Ikuti docs terbaru via Context7; skill ditulis defensif; dites di perangkat user                   |
| Node lokal 24.22.2 di bawah patch keamanan                       | Rendah–Sedang | Sarankan upgrade Node 24.24.0+ / 26.15.1+ saat setup; app sendiri jalan di workerd/bun             |
| Tavily belum ada key                                             | Rendah        | Degrade gracefully + tes jalur tanpa Tavily; jalur dengan key dites pakai mock                     |
| Budget cap meleset karena harga default                          | Sedang        | Harga bisa diedit di Settings; cap dicek sebelum panggilan; usage dicatat setiap call              |
| Service token Access statis / token integrasi bocor              | Tinggi        | Secret tidak pernah di-commit; rotasi terdokumentasi; rate limit; timing-safe compare              |

## Open Questions

- Tidak ada yang memblokir mulai. Konfirmasi user dibutuhkan sebelum: membuat repo GitHub public (Task 24), deploy ke Cloudflare (Task 23/24), dan mengisi API key OpenCode Go (lewat UI Settings, bukan chat).
- Upgrade Node 24.24.0+ disarankan sebelum setup OpenClaw, bukan prasyarat build.
