# Shinpoku v0.1 — Task List

Konvensi: setiap task selesai jika acceptance criteria terpenuhi dan verifikasi dijalankan. Command standar: `bun run lint`, `bun run typecheck`, `bun run test`, `bun run build`.

## Task 1: Scaffold proyek

**Description:** Inisialisasi repo (git init, branch `main`), `package.json` dengan Bun, Vite + React + TypeScript, Hono Worker, `cloudflare.config.ts` (cf CLI 1.0: assets SPA + `runWorkerFirst: ["/api/*"]`, D1 binding, secrets), Ultracite/Biome, `LICENSE` MIT, `.gitignore` (`.dev.vars`, `node_modules`, `dist`, `.cloudflare`), `.dev.vars.example`, `.dev.vars.test`, README awal. Script: `dev`, `build`, `preview`, `deploy`, `test`, `typecheck`, `lint`, `format`, `setup`.

**Acceptance criteria:**

- [x] `bun run build` menghasilkan aset klien + Worker tanpa error.
- [x] `bun run lint` dan `bun run typecheck` hijau pada kode awal.
- [x] `.dev.vars` dan secret lain tidak ter-track git; tidak ada secret di repo.

**Verification:**

- [x] `bun run lint && bun run typecheck && bun run build` sukses.
- [x] `git status` bersih dari file secret.

**Dependencies:** None
**Files likely touched:** `package.json`, `vite.config.ts`, `cloudflare.config.ts`, `tsconfig.json`, `biome.jsonc`, `src/worker/index.ts`, `src/client/main.tsx`, `.gitignore`, `LICENSE`, `README.md`
**Estimated scope:** Large (dikerjakan sekali jalan sebagai fondasi; >5 file konfigurasi)

---

## Task 2: CI GitHub Actions

**Description:** Workflow `.github/workflows/ci.yml`: bun setup, `bun install --frozen-lockfile`, lint, typecheck, test, build. Trigger push & pull_request.

**Acceptance criteria:**

- [x] Workflow valid dan memakai `bun.lock`.
- [x] Semua langkah CI bisa dijalankan lokal dengan urutan sama.

**Verification:**

- [x] Jalankan manual urutan command CI di lokal; semua sukses.
- [x] Review YAML (tidak ada secret hard-coded).

**Dependencies:** Task 1
**Files likely touched:** `.github/workflows/ci.yml`
**Estimated scope:** Small

---

## Task 3: Design tokens dua mode + PWA shell

**Description:** Token CSS semantik terang (palet Fokus) & gelap (palet Malam) sesuai brief; toggle tema (system → light → dark) tersimpan di `localStorage` + meta `theme-color`; font Satoshi (self-host dari Fontshare) + JetBrains Mono (`@fontsource/jetbrains-mono`); shell aplikasi (top bar, nav Hari ini/Roadmap/Chat/Pengaturan) mengikuti kepadatan dashboard Malam di kedua mode; manifest PWA + ikon 進歩 (PNG 192/512/maskable + apple-touch + favicon SVG); animasi masuk halus yang menghormati `prefers-reduced-motion`.

**Acceptance criteria:**

- [x] Mode terang dan gelap sama-sama terbaca dan toggle bertahan setelah reload.
- [x] Tanpa `prefers-color-scheme`/localStorage, default mengikuti sistem.
- [x] Manifest + ikon valid; tidak ada error console di browser.

**Verification:**

- [x] `bun run build` sukses.
- [x] `agent-browser`: buka dev server, screenshot terang & gelap (desktop + 390px), cek toggle, cek `errors` kosong.

**Dependencies:** Task 1
**Files likely touched:** `src/client/styles/tokens.css`, `src/client/app.tsx`, `src/client/theme.ts`, `src/client/components/theme-toggle.tsx`, `public/`
**Estimated scope:** Medium

---

## Checkpoint A (setelah Task 1–3)

- [x] `bun run lint`, `typecheck`, `test`, `build` hijau.
- [x] Shell tampil rapi di mode terang & gelap pada desktop dan mobile.
- [ ] Review singkat dengan human sebelum lanjut.

---

## Task 4: Migrasi D1 awal + helper DB

**Description:** `migrations/0001_init.sql`: tabel `goals`, `roadmaps`, `concepts`, `concept_prerequisites`, `sources`, `concept_sources`, `sessions`, `review_items`, `session_answers`, `chat_messages`, `roadmap_proposals`, `ai_providers`, `settings`, `usage_records` + index yang perlu (`usage_records(created_at)`, `review_items(due_at)`, `sessions(goal_id, local_date)`, `chat_messages(channel, created_at)`). Helper `src/worker/db.ts` untuk query & batch. Binding D1 `DB`.

**Acceptance criteria:**

- [x] Migrasi bersih diterapkan pada D1 lokal/test; tabel & index sesuai brief + `ai_providers`.
- [x] Helper DB terpakai di test contoh.

**Verification:**

- [x] `bun run test` (test migrasi + insert/select dasar via vitest-pool-workers).

**Dependencies:** Task 1
**Files likely touched:** `migrations/0001_init.sql`, `src/worker/db.ts`, `tests/db.test.ts`, `cloudflare.config.ts`
**Estimated scope:** Medium

---

## Task 5: Modul kripto & pembanding timing-safe

**Description:** `src/worker/lib/crypto.ts`: enkripsi/dekripsi AES-GCM 256 dengan kunci turunan HKDF-SHA-256 dari `APP_SECRET`, format `v1.<iv_b64>.<ct_b64>`, masking key (`••••abcd`), `timingSafeEqual` untuk token. Tes round-trip, ciphertext berbeda tiap enkripsi (IV acak), gagal dekripsi dengan secret salah.

**Acceptance criteria:**

- [x] Enkripsi → dekripsi mengembalikan teks asli; IV unik per panggilan.
- [x] Secret salah / format rusak menolak dengan error, bukan data salah.
- [x] `timingSafeEqual` benar untuk panjang beda/sama.

**Verification:**

- [x] `bun run test tests/crypto.test.ts`.

**Dependencies:** Task 1
**Files likely touched:** `src/worker/lib/crypto.ts`, `tests/crypto.test.ts`
**Estimated scope:** Small

---

## Task 6: API & UI Settings

**Description:** `GET/PUT /api/settings`, CRUD `/api/providers` (preset: OpenCode Go, OpenCode Console, OpenRouter, Anthropic API + custom; `protocol`, `base_url`, `model`, `api_key` tulis-saja, `price_in`, `price_out`, `enabled`, `priority`), `active_provider_id`, `budget_cap_usd` (default 5), `timezone` (default `Asia/Jakarta`), `tavily_key` tulis-saja. Key tidak pernah dikembalikan (hanya tersamar); mengosongkan field key saat update mempertahankan key lama. UI Settings: form provider, preset, harga, budget, timezone, tes koneksi (placeholder sampai Task 10).

**Acceptance criteria:**

- [x] Response API tidak pernah memuat plaintext API key/Tavily key.
- [x] Validasi input (base URL http/https, angka non-negatif, protocol enum) menolak input buruk dengan 400.
- [x] UI bisa simpan provider + budget dan menampilkannya kembali setelah reload.

**Verification:**

- [x] `bun run test tests/settings.test.ts`.
- [x] `agent-browser`: isi settings, reload, nilai tampil; cek network response tanpa key. (Tes koneksi provider menyusul Task 10.)

**Dependencies:** Task 4, Task 5, Task 3
**Files likely touched:** `src/worker/routes/settings.ts`, `src/worker/services/settings.ts`, `src/client/screens/Settings.tsx`, `src/client/lib/api.ts`, `tests/settings.test.ts`
**Estimated scope:** Medium

---

## Task 7: Adapter OpenAI-compatible

**Description:** `src/worker/adapters/openai.ts`: chat completion non-stream & stream (SSE), kirim `User-Agent` sendiri + header session ID stabil `x-opencode-session` (sesuai docs OpenCode Go), ekstraksi usage (termasuk `stream_options.include_usage` bila didukung) dan estimasi cadangan, parsing delta, error terstruktur (status, pesan, retryable). Interface adapter bersama di `src/worker/adapters/types.ts`.

**Acceptance criteria:**

- [x] Non-stream mengembalikan teks + usage; stream menghasilkan delta berurutan dan usage/estimasi.
- [x] Error HTTP 4xx/5xx/timeout dipetakan ke error terstruktur.
- [x] Header wajib (User-Agent, session) terkirim (dicek di test fetch mock).

**Verification:**

- [x] `bun run test tests/adapters-openai.test.ts` (fetch mock).

**Dependencies:** Task 1
**Files likely touched:** `src/worker/adapters/types.ts`, `src/worker/adapters/openai.ts`, `tests/adapters-openai.test.ts`
**Estimated scope:** Medium

---

## Task 8: Adapter Anthropic Messages

**Description:** `src/worker/adapters/anthropic.ts`: Messages API non-stream & stream (SSE `message_start`/`content_block_delta`/`message_delta`), header `x-api-key`, `anthropic-version`, system prompt terpisah, usage input/output, error terstruktur. Memenuhi interface adapter yang sama dengan Task 7.

**Acceptance criteria:**

- [x] Non-stream & stream mengembalikan teks + usage.
- [x] Error 4xx/5xx/overloaded dipetakan ke error terstruktur.
- [x] Lolos contract test bersama dengan adapter OpenAI.

**Verification:**

- [x] `bun run test tests/adapters-anthropic.test.ts tests/adapters-contract.test.ts`.

**Dependencies:** Task 7
**Files likely touched:** `src/worker/adapters/anthropic.ts`, `src/worker/adapters/index.ts`, `tests/adapters-anthropic.test.ts`, `tests/adapters-contract.test.ts`
**Estimated scope:** Medium

---

## Task 9: Router AI, fallback, budget guard, usage

**Description:** `src/worker/services/ai.ts`: pilih provider aktif lalu fallback berurutan sesuai prioritas (hanya yang `enabled` & punya key); sebelum panggilan cek budget bulan berjalan (zona waktu settings): ≥80% kembalikan peringatan, ≥100% blokir dengan 402/429 terstruktur; setelah panggilan catat `usage_records` (purpose, provider, model, token, `cost_micros`, `estimated`). Endpoint `GET /api/usage` (ringkasan bulan ini per tujuan + total + status budget). UI: meter budget di shell/Settings + daftar ringkas usage.

**Acceptance criteria:**

- [x] Urutan fallback teruji (provider pertama gagal → provider kedua dipakai; usage dicatat per panggilan).
- [x] Budget 79.9% lolos, 80% beri peringatan, 100% blokir tanpa memanggil fetch.
- [x] `cost_micros = round(in*price_in + out*price_out)`; bulan dihitung pakai timezone settings.

**Verification:**

- [x] `bun run test tests/ai-router.test.ts tests/budget.test.ts`.
- [x] `agent-browser`: chip budget & kartu pemakaian tampil (level warning 84%), terang/gelap & 390px tanpa overflow.

**Dependencies:** Task 4, Task 5, Task 6, Task 7, Task 8
**Files likely touched:** `src/worker/services/ai.ts`, `src/worker/services/budget.ts`, `src/worker/routes/usage.ts`, `src/client/components/BudgetMeter.tsx`, `tests/ai-router.test.ts`
**Estimated scope:** Medium

---

## Task 10: Endpoint tes koneksi provider

**Description:** `POST /api/providers/:id/test`: panggilan kecil non-stream melewati budget guard + mencatat usage, mengembalikan ok/latensi/model/usage atau error jelas. Tombol "Tes koneksi" di Settings.

**Acceptance criteria:**

- [x] Sukses & gagal (401/404/network) ditampilkan jelas di UI tanpa membocorkan key.
- [x] Panggilan tes tercatat di usage dan tunduk pada budget cap.

**Verification:**

- [x] `bun run test tests/providers-test-endpoint.test.ts`.
- [x] UI dites dengan key palsu (401 nyata dari OpenCode Go tampil: "Gagal (auth_error 401): Invalid credential").
- [x] Manual dengan key OpenCode Go asli lewat UI lokal: hasil sesuai (38 in / 14 out, usage aktual); model `deepseek-v4.1-flash`.

**Dependencies:** Task 9
**Files likely touched:** `src/worker/routes/providers.ts`, `src/client/screens/Settings.tsx`, `tests/providers-test-endpoint.test.ts`
**Estimated scope:** Small

---

## Checkpoint B (setelah Task 4–10)

- [x] Semua tes hijau; lint/typecheck/build hijau.
- [x] Tes koneksi OpenCode Go dijalankan dengan key asli (diisi user lewat UI) — berhasil dengan `deepseek-v4.1-flash`.
- [x] Budget guard & pencatatan usage terbukti di test.

---

## Task 11: Layanan riset Tavily + fetch halaman

**Description:** `src/worker/services/research.ts`: client Tavily search (basic) + extract opsional; fetch 2–3 URL hasil (timeout, batas ukuran, `text/html` saja, blokir IP privat/localhost/file & redirect ke alamat privat — SSRF guard), ekstraksi teks bersih, truncation; batas: 3–5 search/roadmap, 1–2 search/chat. Tanpa key → `{ available: false }`. Simpan `sources` (url, title, publisher, fetched_at, quote).

**Acceptance criteria:**

- [x] Tanpa `tavily_key`, fungsi mengembalikan `{ available: false }` tanpa fetch.
- [x] URL privat/localhost/IP internal ditolak; response non-HTML/besar dipotong.
- [x] Hasil berisi daftar sumber ternormalisasi + ringkasan konten untuk prompt.

**Verification:**

- [x] `bun run test tests/research.test.ts` (fetch mock, termasuk kasus SSRF & tanpa key).

**Dependencies:** Task 4, Task 5
**Files likely touched:** `src/worker/services/research.ts`, `src/worker/lib/url-guard.ts`, `tests/research.test.ts`
**Estimated scope:** Medium

---

## Task 12: Generate goal + roadmap

**Description:** `POST /api/goals` (outcome, level, minutes_per_day default 20, days_per_week default 5): AI buat judul goal + roadmap JSON (konsep, prasyarat, alasan, kriteria mastery, sumber), validasi zod, retry sekali jika invalid; riset Tavily if available; simpan goal, roadmap v1, concepts, prereqs, sources dalam batch. Endpoint `GET /api/goals`, `GET /api/roadmap`. Prompt & skema di `src/worker/services/prompts.ts`.

**Acceptance criteria:**

- [x] Output AI valid tersimpan lengkap (konsep pertama `available`, sisanya `locked`; prasyarat & sumber terhubung).
- [x] JSON invalid → retry sekali; tetap invalid → error jelas + tidak ada data setengah tersimpan.
- [x] Tanpa Tavily, roadmap tetap dibuat tanpa sumber palsu; usage tercatat.

**Verification:**

- [x] `bun run test tests/goals-roadmap.test.ts` (AI mock valid, invalid sekali lalu valid, invalid dua kali, tanpa Tavily, aturan semantik prasyarat/sumber, budget habis).

**Dependencies:** Task 9, Task 11
**Files likely touched:** `src/worker/services/roadmap.ts`, `src/worker/services/prompts.ts`, `src/worker/routes/goals.ts`, `src/worker/lib/schemas.ts`, `tests/goals-roadmap.test.ts`
**Estimated scope:** Medium

---

## Task 13: UI onboarding goal + halaman Roadmap

**Description:** Layar onboarding satu halaman (outcome, level: pemula/pernah belajar/paham dasar, menit/hari default 20, hari/minggu default 5), tombol submit dengan status progress 15–40 detik, error & retry. Halaman Roadmap: daftar konsep dengan status, alasan, kriteria mastery, prasyarat, sumber; tombol menuju onboarding bila belum ada goal. State loading/empty/error.

**Acceptance criteria:**

- [x] Submit form membuat goal + roadmap dan mengarahkan ke Today/Roadmap tanpa reload penuh.
- [x] Default 20 menit & 5 hari terisi; validasi field wajib.
- [x] Roadmap menampilkan seluruh informasi konsep & status dengan benar.

**Verification:**

- [x] `bun run build`; `bun run test` (komponen/logic ringan bila ada).
- [x] `agent-browser`: isi form → roadmap tampil (terang & gelap, 390px & desktop), tanpa error console. Diuji nyata dengan DeepSeek V4.1 Flash: 6 konsep, 7 relasi prasyarat, ±15 dtk, 643 token in / 1606 out.

**Dependencies:** Task 12, Task 3
**Files likely touched:** `src/client/screens/Onboarding.tsx`, `src/client/screens/Roadmap.tsx`, `src/client/App.tsx`, `src/client/lib/api.ts`
**Estimated scope:** Medium

---

## Checkpoint C (setelah Task 11–13)

- [x] Tes hijau; roadmap generation teruji untuk kasus valid/invalid/tanpa Tavily.
- [x] Alur buat goal → roadmap terverifikasi di browser (e2e nyata + mock).

---

## Task 14: Review scheduler murni

**Description:** `src/worker/lib/review.ts`: interval `[1,3,7,14,30,60]`, transisi lulus (naik satu tingkat, maks 60) & gagal (reset 1 hari, `lapses++`), pemetaan skor 1–4 (lulus jika ≥3), perhitungan `due_at` berbasis tanggal lokal, pemilihan item due (campur antar konsep), penentuan konsep baru (prasyarat semua `mastered`). Fungsi murni tanpa I/O.

**Acceptance criteria:**

- [x] Semua transisi interval & lapses teruji batas (lulus di 60 tetap 60; gagal di level mana pun → 1 hari).
- [x] Skor 3/4 lulus; 1–2 gagal.
- [x] Konsep hanya `available` jika semua prasyarat `mastered`.

**Verification:**

- [x] `bun run test tests/review.test.ts`.

**Dependencies:** Task 4
**Files likely touched:** `src/worker/lib/review.ts`, `tests/review.test.ts`
**Estimated scope:** Small

---

## Task 15: API today, sesi lazy, penilaian AI, update review

**Description:** `GET /api/today` (sesi lazy per tanggal lokal, item recall due diinterleave, konsep baru berdasarkan prasyarat). `POST /api/today/recall` & `POST /api/today/teach-back`: AI menilai rubrik 1–4 JSON tervalidasi (retry sekali) + umpan balik 2–4 kalimat + jawaban acuan; update `review_items` (due, interval, reps, lapses, hasil terakhir), status concept (`mastered` + buka konsep berikutnya + buat review item pertama saat teach-back lulus; `learning` jika belum), simpan `session_answers`, catat usage, selesaikan sesi. Bila AI gagal (termasuk budget habis): jawaban tersimpan pending + response `needs_self_check` dengan rubrik; `POST /api/today/self-check` menerima `{ answerId, passed }` untuk menilai manual. Hari terlewat tidak di-generate.

**Acceptance criteria:**

- [x] Dua panggilan `GET /api/today` di hari yang sama tidak membuat sesi ganda.
- [x] Skor ≥3 menaikkan interval & (untuk teach-back) menandai konsep `mastered`; skor <3 reset 1 hari.
- [x] Gagal AI → jawaban tersimpan, response memberi opsi self-check, tidak ada update jadwal sebelum self-check.
- [x] Usage tercatat untuk setiap panggilan penilaian.

**Verification:**

- [x] `bun run test tests/today.test.ts` (10 tes: lazy session, lulus, gagal, invalid→retry, AI error/budget → self-check, sesi tanpa konsep, validasi).

**Dependencies:** Task 9, Task 12, Task 14
**Files likely touched:** `src/worker/routes/today.ts`, `src/worker/services/session.ts`, `src/worker/services/grading.ts`, `src/worker/lib/review.ts`, `tests/today.test.ts`
**Estimated scope:** Large → dipecah saat implementasi: (a) today+session creation, (b) grading+review update+self-check

---

## Task 16: UI Today & alur sesi

**Description:** Halaman Today (ringkasan sesi, review due, konsep hari ini, CTA mulai) dan alur sesi bertahap: recall (satu per satu) → konsep (alasan, kriteria, contoh) → tugas/teach-back (textarea) → umpan balik skor + jawaban acuan → ringkasan jadwal review. Termasuk self-check bila AI gagal. Responsif mobile-first; animasi halus; status loading/error.

**Acceptance criteria:**

- [x] Alur lengkap bisa diklik dari Today sampai ringkasan jadwal tanpa dead end.
- [x] Jawaban kosong tidak bisa dikirim; error jaringan menampilkan pesan & bisa coba lagi.
- [x] Tampilan rapi di 390px dan desktop, terang & gelap.

**Verification:**

- [x] `bun run build`.
- [x] `agent-browser`: jalankan satu sesi penuh dengan DeepSeek V4.1 Flash (konsep → teach-back → dinilai AI skor 2/4 → sesi selesai, konsep tetap learning), terang/gelap & 390px tanpa overflow, `errors` kosong.

**Dependencies:** Task 15, Task 3
**Files likely touched:** `src/client/screens/Today.tsx`, `src/client/components/SessionFlow.tsx`, `src/client/lib/api.ts`, `src/client/styles/tokens.css`
**Estimated scope:** Medium

---

## Checkpoint D (setelah Task 14–16)

- [x] Tes hijau; lint/typecheck/build hijau.
- [x] Satu sesi penuh berjalan di browser lokal (data seed/mock) dan jadwal review berubah benar (diuji nyata + 10 tes integrasi).

---

## Task 17: Backend chat + tools + proposal

**Description:** `POST /api/chat` (SSE streaming): konteks = ringkasan bergulir + 10 pesan terakhir + potongan roadmap relevan; tools: `search_web` (Tavily, maks 2/pesan), `fetch_page`, `propose_roadmap_update` (simpan `roadmap_proposals` status `pending`, validasi patch); maks 3 langkah tool per pesan; simpan `chat_messages` (channel `app`); ringkasan diperbarui berkala (mis. setelah 20 pesan); usage untuk setiap panggilan. `GET /api/chat/messages` untuk riwayat. `POST /api/roadmap/proposals/:id/approve|reject` menerapkan patch ke roadmap (versi baru) atau menolak.

**Acceptance criteria:**

- [x] Stream mengirim delta lalu event selesai; pesan tersimpan.
- [x] Tool loop berhenti di 3 langkah; tanpa Tavily `search_web` mengembalikan `available:false` dan AI tidak mengarang sumber.
- [x] Approve proposal mengubah roadmap & menaikkan versi; reject tidak mengubah apa pun.
- [x] Konteks yang dikirim ke AI hanya ringkasan + 10 pesan terakhir (dites).

**Verification:**

- [x] `bun run test tests/chat.test.ts tests/adapters-tools.test.ts` (AI mock streaming + tool call search_web/propose, approve/reject/add/remove, ringkasan bergulir, batas tool loop & search).

**Dependencies:** Task 11, Task 12, Task 9
**Files likely touched:** `src/worker/routes/chat.ts`, `src/worker/services/chat.ts`, `src/worker/services/tools.ts`, `src/worker/routes/proposals.ts`, `tests/chat.test.ts`
**Estimated scope:** Large → dipecah saat implementasi: (a) chat stream+context, (b) tools+tools loop, (c) proposals API

---

## Task 18: UI chat + timeline gabungan + kartu proposal

**Description:** Halaman Chat: timeline pesan app + Telegram (badge kecil "Telegram"), streaming jawaban, input + kirim, error/retry, tampilan proposal pending dengan tombol Terapkan/Tolak. Halaman Roadmap menampilkan proposal pending yang sama.

**Acceptance criteria:**

- [x] Pesan baru muncul & ter-stream; badge Telegram tampil hanya untuk channel `telegram`.
- [x] Approve/reject proposal memperbarui UI tanpa reload.
- [x] Tidak ada HTML mentah dari AI yang dieksekusi (render aman; teks Markdown tampil apa adanya lewat React text node).

**Verification:**

- [x] `bun run build`.
- [x] `agent-browser`: kirim pesan nyata (streaming DeepSeek), tool `propose_roadmap_update` → kartu proposal → Terapkan → Roadmap v2 dengan judul konsep baru; desktop, terang; `errors` kosong.

**Dependencies:** Task 17, Task 13
**Files likely touched:** `src/client/screens/Chat.tsx`, `src/client/components/ProposalCard.tsx`, `src/client/screens/Roadmap.tsx`, `src/client/lib/api.ts`
**Estimated scope:** Medium

---

## Checkpoint E (setelah Task 17–18)

- [x] Tes chat & proposal hijau; chat dengan tool & approval proposal terbukti di browser (e2e nyata + mock).

---

## Task 19: Endpoint integrasi OpenClaw

**Description:** Route `/api/integration/*` dengan middleware Bearer `INTEGRATION_TOKEN` (timing-safe) + rate limit: `GET /context`, `GET /today`, `POST /research`, `POST /chat-log`, `POST /roadmap/propose`. Validasi payload zod; `/today` mengembalikan ringkasan siap-announce (goal, konsep, alasan, kriteria, jumlah review due, link PWA); `/research` mengembalikan `{ available:false }` tanpa Tavily; `/chat-log` menyimpan pesan channel `telegram`. `POST /api/integration/chat` tidak dibuat di v0.1 (di luar default).

**Acceptance criteria:**

- [x] Tanpa/dengan token salah → 401; token benar → 200.
- [x] Rate limit mengembalikan 429 setelah batas terlampaui.
- [x] Semua payload tervalidasi; chat-log tersimpan dan muncul di riwayat; propose membuat proposal pending.
- [x] `/context` & `/today` menyertakan status budget & link PWA (`APP_URL`).

**Verification:**

- [x] `bun run test tests/integration.test.ts`.

**Dependencies:** Task 15, Task 17, Task 11
**Files likely touched:** `src/worker/routes/integration.ts`, `src/worker/lib/rate-limit.ts`, `src/worker/lib/schemas.ts`, `tests/integration.test.ts`
**Estimated scope:** Medium

---

## Task 20: Skill OpenClaw, cron, script

**Description:** `openclaw/skills/shinpoku/SKILL.md` (tools: context, today, research, chat-log, roadmap propose — sesuai kontrak & perilaku OpenClaw-first), `openclaw/cron/reminders.example.yaml` (atau format docs terbaru) dengan jam fleksibel + format pesan 6–8 baris, script shell/TS (`openclaw/scripts/*.sh`) untuk memanggil endpoint dengan `SHINPOKU_URL`, `INTEGRATION_TOKEN`, header Access service token. Panduan singkat di README/docs. Ikuti dokumentasi OpenClaw terbaru via Context7; tandai bagian yang perlu dites di perangkat user.

**Acceptance criteria:**

- [x] Script memanggil endpoint dev Worker dengan token lokal: tanpa token → error jelas, dengan token → JSON benar.
- [x] Instruksi jelas untuk URL, token, dan header Access (`CF-Access-Client-Id`/`CF-Access-Client-Secret`).
- [x] Format pesan pengingat sesuai keputusan (ringkas, tanpa follow-up, baris review hilang jika 0).

**Verification:**

- [x] Jalankan script terhadap `bun run dev` (dev bypass/token lokal): tanpa env/token salah gagal jelas; `context` JSON benar (goal, konsep learning, budget, roadmap v2); `remind` format benar; `research` → `available:false`.
- [x] Review dokumen terhadap docs OpenClaw terbaru (Context7: AgentSkills `SKILL.md`, skill workspace, `openclaw automations add` dengan `--command`/`--announce`).

**Dependencies:** Task 19
**Files likely touched:** `openclaw/skills/shinpoku/SKILL.md`, `openclaw/scripts/today.sh`, `openclaw/integration.ts`, `docs/openclaw.md`
**Estimated scope:** Medium

---

## Checkpoint F (setelah Task 19–20)

- [x] Tes integrasi hijau; script OpenClaw dites terhadap dev Worker.
- [ ] Review dengan human sebelum lanjut ke rilis.

---

## Task 21: Export JSON

**Description:** `GET /api/export`: unduh JSON berisi semua tabel domain (`goals`, `roadmaps`, `concepts`, `concept_prerequisites`, `sources`, `concept_sources`, `sessions`, `review_items`, `session_answers`, `chat_messages`, `roadmap_proposals`, `usage_records` + settings non-secret seperti budget/timezone/provider tanpa key terenkripsi). Kecualikan `api_key_enc`, `tavily_key_enc`, `APP_SECRET`, `INTEGRATION_TOKEN`. Tombol "Export data" di Settings.

**Acceptance criteria:**

- [x] File export tidak memuat ciphertext/key/token apa pun.
- [x] Data yang diekspor konsisten (semua tabel ada, array kosong jika kosong).

**Verification:**

- [x] `bun run test tests/export.test.ts` (cek key terlarang tidak muncul di JSON).

**Dependencies:** Task 6, Task 15, Task 17
**Files likely touched:** `src/worker/routes/export.ts`, `src/client/screens/Settings.tsx`, `tests/export.test.ts`
**Estimated scope:** Small

---

## Task 22: Keamanan & PWA polish

**Description:** Header keamanan (CSP ketat tanpa `unsafe-eval`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options`/`frame-ancestors`), CORS same-origin, rate limit endpoint chat, service worker hanya precache aset statis + navigasi offline shell (tidak pernah `/api/*` atau halaman Access), aksesibilitas (label, fokus terlihat, kontras, `aria-live` untuk feedback, `prefers-reduced-motion`), state loading/empty/error di semua layar, meta PWA lengkap + ikon.

**Acceptance criteria:**

- [x] Semua route memuat header keamanan; CSP tidak memblokir aset sendiri/font.
- [x] Service worker tidak menyimpan response `/api/*` (dicek di test/manual: preview production, Cache Storage hanya `/assets/*`, `/fonts/*`, `/icons/*`, shell).
- [ ] Tidak ada pelanggaran axe basic/console error pada layar utama; navigasi keyboard berfungsi. (console error kosong, fokus keyboard `outline 2px solid` terlihat, overflow 390px 0 di 5 layar; audit axe otomatis belum dijalankan)

**Verification:**

- [x] `bun run test`; `agent-browser` cek console/errors + tema terang/gelap + 390px; cek cache storage di browser (preview production).

**Dependencies:** Task 3, Task 16, Task 18
**Files likely touched:** `src/worker/index.ts`, `src/worker/middleware/security.ts`, `vite.config.ts`, `src/client/styles/tokens.css`, `src/client/App.tsx`
**Estimated scope:** Medium

---

## Task 23: Setup script + README + docs

**Description:** `scripts/setup.ts` (`bun run setup`, juga via `npm run setup`): cek versi bun/node/cf/gh, `npx cf auth login` bila perlu, buat D1 bila belum ada, terapkan migrasi, generate `APP_SECRET` & `INTEGRATION_TOKEN` (dev: `.dev.vars`; prod: secret `cf` lewat file/secret), `.dev.vars.example`, build, deploy (minta konfirmasi), cetak langkah Access (aplikasi Access, policy email OTP, service token, `APP_URL`) dan OpenClaw. README: fitur, arsitektur singkat, setup lokal, deploy, Access, OpenClaw, biaya & privasi, troubleshooting, lisensi. `docs/adr/` bila ada keputusan yang layak.

**Acceptance criteria:**

- [x] `bun run setup --help` jalan; langkah lokal (dev secrets) idempoten tanpa menimpa secret yang ada.
- [x] Tidak ada secret yang ditulis ke file ter-commit; `.gitignore` mencakup `.dev.vars` & `.cloudflare`.
- [x] README bisa diikuti dari nol oleh pemilik akun Cloudflare.

**Verification:**

- [x] Jalankan `bun run setup` di mode lokal (tanpa deploy) di mesin ini; `.dev.vars` tidak berubah (hash sama), migrasi lokal selesai.
- [x] Review README terhadap brief (semua fitur & batasan v0.1).

**Dependencies:** Task 1, Task 9, Task 19
**Files likely touched:** `scripts/setup.ts`, `README.md`, `.dev.vars.example`, `docs/openclaw.md`, `package.json`
**Estimated scope:** Medium

---

## Task 24: Verifikasi akhir & rilis

**Description:** Jalankan seluruh gate kualitas; e2e `agent-browser` untuk alur utama (onboarding → roadmap → sesi → chat → settings/export) di lokal; buat repo GitHub public `kyojinnime/shinpoku` + push (dengan konfirmasi); deploy Worker + D1 (dengan konfirmasi); pasang Cloudflare Access (email OTP) + service token + secrets; smoke test URL `workers.dev`; verifikasi script OpenClaw terhadap URL produksi (token dipegang user).

**Acceptance criteria:**

- [x] CI GitHub hijau (lint, typecheck, test, build).
- [x] URL produksi menolak akses tanpa login Access; setelah login, alur utama jalan. (tanpa login → 302 ke halaman login OTP; service token lolos ke aset + API; verifikasi login OTP di browser oleh pemilik belum)
- [x] Tidak ada secret di riwayat git/repo.
- [x] Checklist brief v0.1 terpenuhi; catatan risiko & hasil tes OpenCode Go dicatat di brief. (deploy/Access selesai; provider production & goal production diisi pemilik setelah login OTP)

**Verification:**

- [x] `bun run lint && bun run typecheck && bun run test && bun run build`.
- [ ] `agent-browser` e2e lokal + smoke test URL produksi (layar terang & gelap, 390px & desktop). (lokal sudah; production: Access redirect 302 + halaman OTP, aset 200, `/api/export` 200 via service token; login OTP di browser belum)
- [x] `git log`/scan repo untuk secret. (hanya key dummy di tests; `.dev.vars*` production/openclaw tidak ter-track)
- [x] D1 production `shinpoku` dibuat + migrasi `0001_init.sql`; Worker production aktif di belakang Access; verifikasi production: tanpa login 302 ke OTP, root+aset 200 dengan service token, `/api/integration/context` 401 tanpa Bearer / 200 dengan Bearer, script OpenClaw `context` 200.

**Dependencies:** Semua task sebelumnya
**Files likely touched:** `README.md`, `shinpoku-brief.md`, konfigurasi deploy
**Estimated scope:** Medium (operasional, butuh konfirmasi user)

---

## Checkpoint G — Rilis

- [x] CI hijau di GitHub.
- [x] Deploy + Access aktif; smoke test lolos. (Access app + policy email OTP + service token OpenClaw; smoke test production via service token lolos; login OTP di browser diverifikasi pemilik)
- [ ] OpenClaw di perangkat user dites (minimal `/context` dan `/today`). (skill tersalin ke `~/.openclaw/workspace/skills/shinpoku`; script `context` ke production 200; `/today` menunggu goal production + `chat_id` cron)
- [x] Catatan risiko tersisa ditulis di brief.

---

## Phase 7 — Upgrade learning engine (belajar dulu, baru diuji)

## Task 25: Migrasi D1 learning engine

**Description:** `migrations/0002_learning_engine.sql`: tambah `concepts.objective`, `teach_back_passed`, `lesson_variant`; tabel `concept_lessons` (content JSON, `is_fallback`, `needs_regeneration`, `variant`); kolom `review_items.kind` (`recall`/`application`) dengan backfill dari interval; perluas `session_answers.kind` (`application`) + `feedback_detail`; perluas `usage_records.purpose` (`lesson`). Tabel dengan CHECK lama dibangun ulang tanpa menghapus data.

**Acceptance criteria:**
- [x] Migrasi diterapkan ke D1 lokal dan test pool; data lama tetap ada.
- [x] `bun run db:migrate:local` dan `bun run setup` idempoten.
- [x] Tabel/kolom baru teruji lewat `tests/db.test.ts` dan tes fitur.

**Verification:**
- [x] `bun run db:migrate:local` (applied `0002_learning_engine.sql`).
- [x] `bun run test` (db, lesson, today, review, export, chat, goals-roadmap).

**Dependencies:** Task 4, Task 15
**Files likely touched:** `migrations/0002_learning_engine.sql`, `tests/reset-db.ts`, `tests/db.test.ts`
**Estimated scope:** Medium

---

## Task 26: Mini-lesson schema, fallback, upgrade, invalidasi proposal

**Description:** `src/worker/lib/lesson-schema.ts` (zod strict) + `src/worker/services/lesson.ts`: generate lazy, validasi zod + retry sekali, sumber hanya dari `concept_sources`, fallback jujur bertanda, upgrade pada sesi berikutnya, regenerasi sudut berbeda, recap + tugas aplikasi baru. Proposal `update_concept` (title/objective/why/mastery_criteria) menghapus cache lesson dan bukti teach-back; reorder tidak.

**Acceptance criteria:**
- [x] Lesson valid tersimpan di `concept_lessons`, dipakai ulang tanpa panggilan AI baru.
- [x] Output invalid 2× → fallback dengan `quick_check` kosong dan tanpa URL karangan; `usage_records.purpose='lesson'` tercatat.
- [x] Fallback dapat di-upgrade pada sesi berikutnya; proposal menghapus cache + bukti teach-back.

**Verification:**
- [x] `bun run test tests/lesson.test.ts`.
- [x] `bun run test tests/goals-roadmap.test.ts` (objective) dan `tests/chat.test.ts` (proposal).

**Dependencies:** Task 25
**Files likely touched:** `src/worker/lib/lesson-schema.ts`, `src/worker/services/lesson.ts`, `src/worker/services/prompts.ts`, `src/worker/services/roadmap.ts`, `src/worker/services/proposals.ts`, `src/worker/lib/proposal-schema.ts`, `src/worker/lib/roadmap-schema.ts`, `tests/lesson.test.ts`, `tests/goals-roadmap.test.ts`
**Estimated scope:** Large

---

## Task 27: Engine sesi dua gerbang + rotasi review

**Description:** `session.ts`: review due campuran jenis (interleaved maks 10) → lesson → quick check (validasi server, tanpa skor) → teach-back (maks 2, retry dengan arahan sudut berbeda) → aplikasi (maks 2) → mastery hanya jika keduanya lulus; review pertama H+1. Gagal teach-back 2×: sesi selesai, `learning`, `lesson_variant++`, `needs_regeneration=1`. Gagal aplikasi saja: bukti teach-back disimpan; sesi besok mode `application_only` dengan recap + tugas baru. Self-check tetap tersedia untuk kedua gerbang. Review lulus naik interval + rotasi jenis; gagal reset 1 hari + `recall`.

**Acceptance criteria:**
- [x] Tidak ada pertanyaan sebelum lesson+contoh (kecuali warmup tanpa nilai/quick check tetap setelah lesson).
- [x] Mastery hanya setelah teach-back + aplikasi lulus; review pertama H+1 `recall`.
- [x] Retry teach-back/aplikasi di sesi sama; gagal kedua memicu kelanjutan yang benar; review gagal reset 1 hari.

**Verification:**
- [x] `bun run test tests/today.test.ts tests/review.test.ts`.
- [x] E2E lokal dengan AI nyata: lesson → 2 quick check → teach-back gagal/retry (lalu simulasi sesi besok varian baru) → teach-back lulus → aplikasi lulus skor 4/4 → konsep `mastered`, review H+1 `recall`.

**Dependencies:** Task 25, Task 26
**Files likely touched:** `src/worker/services/session.ts`, `src/worker/services/grading.ts`, `src/worker/lib/review.ts`, `src/worker/routes/today.ts`, `src/shared/session.ts`, `src/shared/roadmap.ts`, `src/worker/lib/schemas.ts`, `tests/today.test.ts`, `tests/review.test.ts`
**Estimated scope:** Large

---

## Task 28: Feedback terstruktur, konteks tutor chat, export

**Description:** Grader zod 1–4 + `what_right`, `what_wrong`, `explanation`, `reference_answer`, `next_step` (temperature 0.2, max token cukup); simpan di `session_answers.feedback_detail`. `POST /api/chat` menerima `context` opsional tervalidasi untuk tutor, disisipkan ke system prompt tanpa disimpan. Export menyertakan `concept_lessons`.

**Acceptance criteria:**
- [x] Feedback tersimpan dan dikembalikan lengkap; self-check tetap jalan saat AI gagal/budget habis.
- [x] Konteks tutor memengaruhi prompt chat tetapi tidak tersimpan sebagai pesan dan tidak mengubah mastery.
- [x] Export tanpa secret tetap utuh dan memuat `concept_lessons`.

**Verification:**
- [x] `bun run test tests/today.test.ts tests/chat.test.ts tests/export.test.ts`.

**Dependencies:** Task 26
**Files likely touched:** `src/worker/services/grading.ts`, `src/worker/services/prompts.ts`, `src/worker/services/chat.ts`, `src/worker/routes/chat.ts`, `src/worker/services/export.ts`, `src/worker/lib/schemas.ts`, `src/shared/chat.ts`, `src/shared/usage.ts`, `tests/chat.test.ts`, `tests/export.test.ts`
**Estimated scope:** Medium

---

## Task 29: UI learning engine + verifikasi

**Description:** `LessonPanel` (objective, warmup opsional, penjelasan, contoh benar + kode/output, miskonsepsi, sumber, quick check berulang), `FeedbackPanel` (feedback mengajar lengkap, jawaban acuan, langkah lanjut, retry, self-check, Tanya tutor), alur sesi baru + recap mode app-only, ChatPage kartu konteks `sessionStorage`, Roadmap/Today menampilkan objective, CSS memakai token existing.

**Acceptance criteria:**
- [x] Alur sesi lengkap tanpa dead end pada desktop dan 390px; loading/error/empty state tersedia.
- [x] Tombol Tanya tutor membawa konteks dan tampil di Chat; kartu bisa ditutup.
- [x] Dua tema, konsol bersih, tanpa overflow 390px; dokumentasi (README, GLOSSARY, tasks) diperbarui.

**Verification:**
- [x] `bun run typecheck`, `bun run lint`, `bun run test` (20 file, 132 tes), `bun run build`.
- [x] `agent-browser` lokal: satu sesi penuh AI nyata (mastered + review H+1), quick check salah/coba lagi, teach-back retry, aplikasi skor 4/4, Tanya tutor + chat nyata, konsol bersih, terang/gelap, 390px overflow 0 pada Today/Roadmap/Chat/Pengaturan.
- [x] Deploy production setelah konfirmasi pemilik: migrasi D1 `0002_learning_engine.sql` diterapkan; Worker version `0e26e3a9-29a0-4c58-8546-9f60fcf01a81`; smoke test production: root tanpa Access 302 ke halaman login, root dengan service token 200, `/api/export` 200 (`concept_lessons` ada, tanpa secret/CSP/no-store), `/api/integration/context` tanpa Bearer 401 / dengan Bearer 200, `/api/integration/today` 200; `cf d1 migrations list` kosong (semua diterapkan).

**Dependencies:** Task 27, Task 28
**Files likely touched:** `src/client/components/session-flow.tsx`, `src/client/components/lesson-panel.tsx`, `src/client/components/feedback-panel.tsx`, `src/client/screens/today-page.tsx`, `src/client/screens/roadmap-page.tsx`, `src/client/screens/chat-page.tsx`, `src/client/lib/api.ts`, `src/client/lib/format.ts`, `src/client/lib/tutor-context.ts`, `src/client/components/proposal-list.tsx`, `src/client/styles/app.css`
**Estimated scope:** Large

---

## Phase 8 — Sumber referensi: riset per Concept, video YouTube, sumber chat (Ronde 5)

## Task 30: Migrasi D1 sumber referensi

**Description:** `migrations/0003_reference_sources.sql`: `concepts.researched_at`, `sources.kind` (`article`/`video`, default `article`, CHECK), `chat_messages.sources` (JSON default `[]`). Aditif, data lama tetap ada dan default aman.

**Acceptance criteria:**
- [x] Migrasi diterapkan di D1 lokal dan test pool; data lama aman.
- [x] Default `article` dan `[]` teruji lewat `tests/db.test.ts`.

**Verification:**
- [x] `bun run test tests/db.test.ts`; state D1 lokal mencatat `0003_reference_sources.sql`.

**Dependencies:** Task 25
**Files likely touched:** `migrations/0003_reference_sources.sql`, `tests/db.test.ts`
**Estimated scope:** Small

---

## Task 31: Riset per Concept + verifikasi video YouTube

**Description:** `research.ts`: query artikel per Concept (judul + objective) + query video `"<judul> youtube tutorial"`; kandidat video hanya URL YouTube kanonik (watch/youtu.be/shorts/embed/live) yang diverifikasi via YouTube oEmbed (judul + channel); kandidat gagal dilewati tanpa menggagalkan riset artikel; `conceptResearchQueries`; `researchTopic` menerima `videoQuery`. `roadmap.ts`: `saveConceptSources` menggabungkan sumber tanpa duplikat URL (update metadata sumber yang ada), `getConceptSources`. `lesson.ts`: `researchConceptIfNeeded` menjalankan riset lazy sekali per Concept (`researched_at`), maks 3 halaman, hasil disimpan ke `sources`/`concept_sources`; gagal/kosong tetap ditandai dan tidak diulang; tanpa Tavily tidak ada sumber.

**Acceptance criteria:**
- [x] Video YouTube hanya disimpan setelah oEmbed valid; video gagal verifikasi tidak menggagalkan artikel.
- [x] Riset per Concept hanya jalan sekali (penanda `researched_at`), tidak menduplikasi URL, sumber lama dipertahankan.
- [x] Tanpa Tavily / Tavily gagal total → lesson tetap dibuat tanpa sumber, tanpa riset ulang.

**Verification:**
- [x] `bun run test tests/research.test.ts tests/lesson.test.ts`.

**Dependencies:** Task 30, Task 26
**Files likely touched:** `src/worker/services/research.ts`, `src/worker/services/roadmap.ts`, `src/worker/services/lesson.ts`, `src/shared/research.ts`, `src/shared/roadmap.ts`, `tests/research.test.ts`, `tests/lesson.test.ts`
**Estimated scope:** Medium

---

## Task 32: Sumber di lesson, feedback, dan prompt

**Description:** Lesson hanya boleh mengutip URL dari `concept_sources` (maks 5 unik, quote ≤600, video diutamakan bila ada lewat `selectConceptSources`); prompt memberitahu daftar sumber yang boleh dikutip, melarang mengarang URL, dan melarang mengutip isi/transkrip video (video referensi tontonan). Feedback penilaian teach-back/aplikasi membawa sumber Concept yang sama (`feedbackSources`), termasuk review.

**Acceptance criteria:**
- [x] Output lesson dengan URL di luar sumber Concept ditolak; >5 atau duplikat ditolak; aturan video ada di prompt.
- [x] Feedback/review membawa sumber Concept yang sama tanpa riset atau panggilan AI tambahan.

**Verification:**
- [x] `bun run test tests/lesson.test.ts tests/today.test.ts`.

**Dependencies:** Task 31
**Files likely touched:** `src/worker/lib/lesson-schema.ts`, `src/worker/services/prompts.ts`, `src/worker/services/lesson.ts`, `src/worker/services/session.ts`, `tests/lesson.test.ts`, `tests/today.test.ts`
**Estimated scope:** Medium

---

## Task 33: Sumber chat nyata dari tool `search_web`

**Description:** `chat-tools.ts`: `executeChatTool` mengumpulkan sumber hasil `search_web` ke state (unik, maks 5 per pesan; quote dipotong). `chat.ts`: sumber disimpan di `chat_messages.sources` (JSON) bersama jawaban asisten (bukan ekstraksi teks AI), dikirim di event `done` dan `GET /api/chat/messages` (divalidasi ulang saat dibaca, default `[]` untuk pesan lama/Telegram). Prompt chat memuat aturan sumber.

**Acceptance criteria:**
- [x] Sumber tersimpan dari tool nyata, muncul di event `done` dan riwayat; tanpa `search_web` tetap `[]`.
- [x] Dedupe dan batas 5 sumber lintas panggilan `search_web` dalam satu pesan.

**Verification:**
- [x] `bun run test tests/chat.test.ts`.

**Dependencies:** Task 31
**Files likely touched:** `src/worker/services/chat-tools.ts`, `src/worker/services/chat.ts`, `src/worker/services/prompts.ts`, `src/shared/chat.ts`, `tests/chat.test.ts`
**Estimated scope:** Medium

---

## Task 34: UI `SourceList` + dokumentasi

**Description:** Komponen `SourceList` (badge Artikel/Video, domain/publisher, kutipan singkat, empty state "Sumber tidak tersedia") dipakai di `LessonPanel`, `FeedbackPanel`, `ChatBubble` (selalu tampil untuk balasan asisten), dan `RoadmapPage` (menggantikan markup sumber lama; pesan lama "Tavily tidak aktif" dihapus). Dokumentasi: README, `shinpoku-brief.md` (Ronde 5), `tasks/plan.md`, `tasks/todo.md`, `GLOSSARY.md`.

**Acceptance criteria:**
- [x] Semua permukaan sumber memakai `SourceList`; Roadmap menampilkan badge jenis + empty state.
- [x] Dokumen mencatat keputusan Ronde 5 dan status jujur (production dictatat setelah deploy).

**Verification:**
- [x] `bun run lint && bun run typecheck && bun run build`.
- [x] Review diff dokumen.

**Dependencies:** Task 32, Task 33
**Files likely touched:** `src/client/components/source-list.tsx`, `src/client/components/lesson-panel.tsx`, `src/client/components/feedback-panel.tsx`, `src/client/screens/chat-page.tsx`, `src/client/screens/roadmap-page.tsx`, `src/client/styles/app.css`, `README.md`, `shinpoku-brief.md`, `tasks/plan.md`, `tasks/todo.md`, `GLOSSARY.md`
**Estimated scope:** Medium

---

## Task 35: Verifikasi lokal ronde referensi

**Description:** Gate lokal (`lint`, `typecheck`, `test`, `build`) + E2E browser dengan AI dan Tavily nyata: (a) goal lokal yang ada — buka Today, sesi Concept available "map: Mengubah Setiap Elemen" memicu riset per Concept + lesson + sumber (Artikel/Video sesuai hasil nyata) → quick check → teach-back → aplikasi sampai `mastered`; (b) goal baru dari Onboarding "Python dasar" (pemula, 20 menit/hari, 5 hari/minggu) → roadmap + sumber; (c) Chat minta pencarian web yang memicu `search_web` → sumber tampil di balasan dan riwayat; cek Roadmap `SourceList`, chat empty state, dua tema, 390px tanpa overflow, konsol bersih. Key Tavily diisi pemilik lewat Settings lokal.

**Acceptance criteria:**
- [x] Gate lokal hijau (`lint`, `typecheck`, `test`, `build`).
- [x] E2E nyata berhasil untuk goal lokal, onboarding Python dasar, dan chat bersumber; tidak ada console error/overflow 390px.
- [x] Bug yang ditemukan diperbaiki dan dites ulang. (Tidak ada bug kode baru; API key OpenCode Go lokal sempat expired dan sudah diganti pemilik.)

**Verification:**
- [x] `bun run lint && bun run typecheck && bun run test && bun run build` (109 file lint ok, 20 file / 143 tes lulus).
- [x] `agent-browser`: goal lokal `Map, Filter, Reduce untuk Data Harian` — review recall (self-check karena key lama expired), lesson `map: Mengubah Setiap Elemen` dengan riset per Concept (`researched_at` terisi, 1 sumber Video YouTube terverifikasi oEmbed + 3 Artikel), quick check 2/2, teach-back lulus, tugas aplikasi lulus → `mastered`, review pertama `recall` H+1 (2026-12-25), sumber tampil di lesson/feedback; onboarding `Dasar Python untuk Skrip Pengolah Data Harian` (pemula, 20/5) → roadmap v1 6 konsep + 12 sumber Artikel; chat `search_web` → 5 sumber unik tersimpan di `chat_messages.sources` dan tampil di balasan; konsol bersih, dua tema (terang/gelap), overflow 0 di 390px (Roadmap/Today/Chat/Pengaturan).

**Dependencies:** Task 34
**Files likely touched:** (perbaikan bila ada), `tasks/todo.md`
**Estimated scope:** Medium

---

## Task 36: Commit, push, deploy production, smoke test

**Description:** Commit 1: semua kode + tes Phase 7 dan Ronde 5. Commit 2: dokumentasi. Push ke GitHub dan tunggu CI hijau. Dengan konfirmasi pemilik: terapkan migrasi `0003_reference_sources.sql` ke D1 production, deploy Worker, smoke test production (tanpa login 302 ke OTP; dengan service token root 200, `/api/export` 200 berisi `concept_lessons` + kolom baru tanpa secret, `/api/integration/context` 401/200, `/api/integration/today` 200), catat versi Worker + status di README/brief/plan/todo, lalu commit 3 docs production dan push.

**Acceptance criteria:**
- [x] Commit kode + commit docs + commit docs production ada di GitHub; CI hijau.
- [x] Migrasi `0003_reference_sources.sql` diterapkan di D1 production dan Worker baru aktif.
- [x] Smoke test production lolos dan status dicatat di dokumen.

**Verification:**
- [x] `git status` bersih setelah push; cek CI/`gh run` (commit `7eb7feb`, `dba9fd2`, docs production menyusul; CI hijau untuk push pertama).
- [x] Smoke test production via service token (`.dev.vars.openclaw`): tanpa auth root 302 ke login Access; service token root 200 + CSP/nosniff/frame DENY/referrer; `/api/export` 200 `no-store`, tanpa secret, memuat `concept_lessons`; `/api/integration/context` 401 tanpa Bearer / 200 dengan Bearer; `/api/integration/today` 200; `/api/integration/research` 200 `available:true` (3 sumber). Migrasi `0003_reference_sources.sql` applied; daftar migrasi production kosong. Worker version `2f01995b-80a2-4f96-9fb8-fa0c1485ad86`.

**Dependencies:** Task 35
**Files likely touched:** `README.md`, `shinpoku-brief.md`, `tasks/plan.md`, `tasks/todo.md`
**Estimated scope:** Medium (operasional, butuh konfirmasi user)

---

## Phase 9 — Perbaikan ID konsep proposal + backlog keamanan (25 Des 2026)

## Task 37: UUID ketat untuk proposal roadmap (chat + OpenClaw)

**Description:** `prompts.ts` menampilkan `(id: <uuid>)` pada daftar konsep di system prompt chat + aturan `propose_roadmap_update` wajib UUID; `chat-tools.ts` memperjelas deskripsi `concept_id`/`after_concept_id` dan mengembalikan `toolError` berisi pesan error saat `createProposal` gagal. `proposals.ts`: `buildPatchPlan()` dipakai bersama oleh `createProposal` (validasi saat dibuat) dan `applyPatch`; pesan `concept_not_found` menyebut gunakan UUID konsep, bukan nomor urut. `integration.ts`: `IntegrationContextDto.concepts[]` (`id`, `position`, `status`, `title`) di `/context` (kosong bila belum ada roadmap) + `POST /roadmap/propose` memetakan `ProposalError` ke 400 JSON. `SKILL.md` + `docs/openclaw.md` diperbarui.

**Acceptance criteria:**
- [x] Prompt chat memuat UUID tiap konsep dan melarang nomor urut untuk `concept_id`/`after_concept_id`.
- [x] `GET /api/integration/context` mengembalikan `concepts[]` ber-UUID; `POST /api/integration/roadmap/propose` dengan ID angka ditolak 400 `concept_not_found` tanpa menyimpan proposal pending.
- [x] Tool chat `propose_roadmap_update` dengan ID angka mengembalikan error ke AI, tidak menyimpan proposal, dan roadmap tidak berubah.
- [x] Proposal lama berangka tetap ditolak saat approve (tidak ada auto-resolve posisi).

**Verification:**
- [x] `bun run lint`, `bun run typecheck`, `bun run test` (20 file / 144 tes lulus), `bun run build`.
- [x] Tes baru: prompt memuat `(id: <uuid>)` + aturan UUID; tool menolak `after_concept_id: "1"`; integration context `concepts[]` dan propose angka 400.

**Dependencies:** Task 17, Task 19
**Files likely touched:** `src/worker/services/prompts.ts`, `src/worker/services/chat-tools.ts`, `src/worker/services/proposals.ts`, `src/worker/routes/integration.ts`, `src/shared/integration.ts`, `tests/chat.test.ts`, `tests/integration.test.ts`, `openclaw/skills/shinpoku/SKILL.md`, `docs/openclaw.md`
**Estimated scope:** Medium

---

## Task 38: Verifikasi nyata, backlog keamanan, rilis

**Description:** Smoke chat nyata lokal (AI diminta menambah konsep setelah konsep nomor 6; proposal harus memakai UUID, disetujui lewat UI → roadmap v2 dengan konsep baru + prasyarat benar); cek integration context `concepts[]` + penolakan ID angka; tulis `docs/security-backlog.md` (10 temuan audit source-only + catatan yang sudah aman/belum divalidasi) dan tautkan di README/todo; commit kode lalu commit docs, push, CI hijau; deploy production tanpa migrasi schema setelah konfirmasi, smoke test production, catat versi.

**Acceptance criteria:**
- [x] Smoke chat nyata lokal berhasil: AI memakai UUID `27c58567-...` (posisi 6), proposal pending tersimpan, diterapkan via UI → roadmap v2, konsep baru posisi 7 `Modul dan Import di Python` dengan prasyarat Function.
- [x] `GET /api/integration/context` lokal berisi `concepts[]` (7 konsep); `POST /roadmap/propose` dengan `after_concept_id: "1"` → 400 `concept_not_found`; tidak ada console/page error.
- [x] `docs/security-backlog.md` dibuat dan ditautkan README/todo; `openclaw/skills/shinpoku/SKILL.md` disinkronkan ke salinan terpasang (`~/.openclaw/workspace/skills/shinpoku/SKILL.md`, hash sama).
- [x] Commit kode (`403f178`) + commit docs (`b70eac6`) di-push; CI hijau (run `51696900866`).
- [x] Deploy production (tanpa migrasi schema) + smoke test production + catat versi. Worker version `4e19f1fb-97a2-46a7-a9e6-2815bce49e4d`.

**Verification:**
- [x] `bun run lint` (109 file), `bun run typecheck`, `bun run test` (20 file / 144 tes), `bun run build`.
- [x] `git status` bersih + `gh run` sukses (run terbaru sebelum deploy).
- [x] Smoke production via service token (`.dev.vars.openclaw`): tanpa auth root 302; service token root 200 + CSP; export 200 tanpa secret; `context` tanpa bearer 401 / dengan bearer 200 `concepts=6` (contoh `f27b11bd-...`, posisi 1, judul `Fungsi dasar processor dalam komputer`); `POST /roadmap/propose` dengan `after_concept_id: "1"` → 400 dan `roadmap_proposals` tetap 1; `today` 200. Catatan: 1 proposal pending lama production masih memakai `"6"` (harus ditolak & diusulkan ulang oleh pemilik).

**Dependencies:** Task 37
**Files likely touched:** `docs/security-backlog.md`, `README.md`, `shinpoku-brief.md`, `tasks/plan.md`, `tasks/todo.md`, `openclaw/skills/shinpoku/SKILL.md`, `docs/openclaw.md`
**Estimated scope:** Medium (operasional, butuh konfirmasi user)

---

## Phase 10 — Multi-roadmap harian (maks 3 aktif) (25 Des 2026)

### Task 39: Migrasi & layanan multi-roadmap (limit 3, terpilih, arsip, auto-selesai)

**Description:** `migrations/0004_multi_roadmap.sql` aditif: `roadmaps.finished_reason TEXT CHECK (finished_reason IN ('completed','manual'))` + backfill arsip lama ke `manual`. `roadmap.ts`: `MAX_ACTIVE_ROADMAPS=3`, `listActiveRoadmaps`, `getActiveRoadmapById`, `getRoadmapById`, `countActiveRoadmaps`, `assertActiveRoadmapSlot`, `getSelectedRoadmapId`/`getSelectedRoadmap`/`selectRoadmap` (setting `selected_roadmap_id`, fallback roadmap aktif terbaru), `archiveRoadmap` (manual), `completeRoadmapIfAllMastered` (otomatis), `listRoadmapsOverview`; `terminalRoadmapStatements` menandai goals/roadmaps `archived` + reject proposal pending. `createGoalWithRoadmap` cek slot sebelum AI dan sebelum batch, lalu upsert `selected_roadmap_id` ke roadmap baru. Route: `GET /api/roadmaps`, `GET /api/roadmap?roadmapId=`, `POST /api/roadmaps/:id/select`, `POST /api/roadmaps/:id/archive`; `proposals.ts`: create/approve menolak roadmap non-aktif, approve memakai `getRoadmapById` + `completeRoadmapIfAllMastered`, `listProposals` filter `roadmapId` opsional; `session.ts`: `finalizeApplicationAnswer` menandai selesai otomatis + reject pending saat Concept terakhir mastered; `export.ts` menyertakan `selected_roadmap_id` (non-secret).

**Acceptance criteria:**
- [x] Goal ke-4 ditolak `409 active_roadmap_limit` dengan pesan "Selesaikan atau arsipkan salah satu roadmap dulu." tanpa memanggil AI/menyimpan data; arsip membebaskan slot.
- [x] Roadmap baru otomatis terpilih; pindah roadmap via select; fallback ke roadmap aktif terbaru saat terpilih selesai/arsip; `null` bila tidak ada aktif.
- [x] Arsip manual & auto-selesai (semua Concept mastered, termasuk lewat proposal remove) menandai `archived` + `finished_reason`; keluar dari Today; review tidak ditagih; data & review tetap ada di export; proposal pending auto-rejected; approve/create untuk roadmap non-aktif ditolak.
- [x] `finished_reason` punya CHECK valid; migrasi 0004 diterapkan lokal.

**Verification:**
- [x] `bun run db:migrate:local` → applied `0004_multi_roadmap.sql` (lokal).
- [x] `bun run test tests/multi-roadmap.test.ts tests/today.test.ts tests/db.test.ts` (semua lulus; termasuk 6 tes multi-roadmap + DB CHECK).
- [x] `bun run test` (21 file / 155 tes lulus setelah perubahan).

**Dependencies:** Phase 9
**Files likely touched:** `migrations/0004_multi_roadmap.sql`, `src/worker/services/roadmap.ts`, `src/worker/services/proposals.ts`, `src/worker/services/session.ts`, `src/worker/services/export.ts`, `src/worker/routes/goals.ts`, `src/worker/routes/proposals.ts`, `src/worker/routes/today.ts`, `src/worker/lib/schemas.ts`, `src/shared/roadmap.ts`, `src/shared/session.ts`, `tests/multi-roadmap.test.ts`, `tests/today.test.ts`, `tests/db.test.ts`
**Estimated scope:** Large

### Task 40: UI multi-roadmap (Today banyak sesi, switcher Roadmap, Selesai, Onboarding)

**Description:** `TodayResponse` menjadi `{ localDate, roadmaps: TodayRoadmapDto[] }`; `TodayPage` menampilkan kartu "Sesi hari ini" untuk semua roadmap aktif (judul goal, konsep hari ini, progres, recall due, tombol mulai) dan memilih kartu mana pun; `SessionFlow`/`LessonPanel` meneruskan `roadmapId` ke lesson/quick-check/recall/teach-back/application/self-check. `RoadmapPage`: pengalih roadmap aktif (select), penanda "terpilih untuk Chat", konfirmasi inline arsip manual, bagian **Selesai** read-only (badge Selesai/Diarsipkan + progres), empty state tanpa roadmap aktif; proposal difilter per roadmap terpilih. `OnboardingPage` membaca `?outcome=` dari Chat. `ChatPage` menampilkan chip roadmap terpilih dan navigasi saat `done.onboardingOutcome`. CSS kelas `.today-grid`, `.roadmap-switcher`, `.roadmap-tab`, `.finished-section`, dll.

**Acceptance criteria:**
- [x] Today menampilkan semua roadmap aktif (maks 3) sebagai kartu sesi yang bisa dimulai dalam urutan bebas.
- [x] Roadmap punya switcher roadmap aktif, roadmap terpilih, tombol arsip dengan konfirmasi, dan bagian Selesai read-only.
- [x] Onboarding terisi dari `?outcome=`; error 409 limit tampil di form; layout rapi 390px/desktop dua tema.

**Verification:**
- [x] `bun run build` (Vite + Worker) sukses.
- [x] `agent-browser` lokal: Today 3 kartu (Python/Map/TS) → pilih kartu Map saat terpilih Python membuka review `map: Mengubah Setiap Elemen`; Roadmap switcher pindah ke Map; Onboarding goal ke-4 menampilkan "Selesaikan atau arsipkan salah satu roadmap dulu."; arsip manual Map via konfirmasi menampilkan badge DIARSIPKAN di bagian Selesai dan fallback terpilih ke Python; selesai otomatis Python (7/7) memunculkan badge SELESAI dan kartu hilang dari Today (sisa 1 kartu TS).

**Dependencies:** Task 39
**Files likely touched:** `src/client/screens/today-page.tsx`, `src/client/screens/roadmap-page.tsx`, `src/client/screens/onboarding-page.tsx`, `src/client/screens/chat-page.tsx`, `src/client/components/session-flow.tsx`, `src/client/components/lesson-panel.tsx`, `src/client/lib/api.ts`, `src/client/styles/app.css`
**Estimated scope:** Large

### Task 41: Chat multi-roadmap + open_onboarding + proposal target terpilih

**Description:** `prompts.ts`: konteks semua roadmap aktif + roadmap terpilih (konsep ber-UUID), aturan bertanya dulu jika topik tidak jelas, pertanyaan "Gabung roadmap yang ada atau buat roadmap baru?" untuk "mau belajar X", aturan join via `propose_roadmap_update` ke roadmap terpilih dan buat baru via `open_onboarding` (hanya jika < 3 aktif; jika 3 katakan selesaikan/arsipkan dulu). `chat-tools.ts`: tool `open_onboarding({ outcome })`, state `onboardingOutcome`, cek slot di server, `propose_roadmap_update` memakai `getSelectedRoadmap` bukan roadmap terakhir. `chat.ts`: muat `listActiveRoadmaps` + `getSelectedRoadmapId`, kirim `onboardingOutcome` di event `done`. `chat-page.tsx`: navigasi ke `/onboarding?outcome=...` saat ada `onboardingOutcome`, label tool, chip roadmap terpilih.

**Acceptance criteria:**
- [x] Prompt chat memuat semua roadmap aktif, roadmap terpilih, aturan tanya gabung/buat baru, dan larangan memanggil `open_onboarding` saat 3 aktif.
- [x] `propose_roadmap_update` menyimpan proposal pada roadmap terpilih (bukan roadmap terbaru).
- [x] `open_onboarding` mengisi `done.onboardingOutcome` saat slot tersedia dan menolak dengan pesan slot penuh saat 3 aktif; Chat nyata membuka Onboarding terisi setelah user memilih buat baru.

**Verification:**
- [x] `bun run test tests/chat.test.ts` (tes baru multi-roadmap + open_onboarding lulus).
- [x] `agent-browser` + AI nyata lokal: "Saya mau belajar Rust dari nol" → AI bertanya gabung roadmap yang ada atau buat roadmap baru; balasan "Buat roadmap baru, outcome: ..." → navigasi ke `/onboarding?outcome=Bisa%20menulis%20CLI%20sederhana%20di%20Rust%20dari%20nol` dengan field outcome terisi.

**Dependencies:** Task 39, Task 40
**Files likely touched:** `src/worker/services/prompts.ts`, `src/worker/services/chat-tools.ts`, `src/worker/services/chat.ts`, `src/client/screens/chat-page.tsx`, `src/shared/chat.ts`, `tests/chat.test.ts`
**Estimated scope:** Medium

### Task 42: Integrasi OpenClaw multi-roadmap + skill/docs/script

**Description:** `integration.ts`: `/context` aditif (`selectedRoadmapId` + `roadmaps[]` tiap roadmap aktif berisi goal/roadmap/concepts/currentConcept/dueReviews/progress/lastCompletedSession/selected; field lama untuk roadmap terpilih), `/today` aditif (`roadmaps[]` tiap item `roadmapId`, `goalTitle`, `concept`, `dueReviews`, `progress`, `sessionStatus`, `teachBackPrompt`, `link`, `selected`; field lama untuk terpilih), `/roadmap/propose` menerima `roadmap_id` opsional (fallback roadmap terpilih; non-aktif 404). `shinpoku.ts`: `propose --roadmap-id`, `remind` mencetak blok per roadmap aktif dipisah baris kosong / "Belum ada roadmap aktif." saat 404. `SKILL.md` + `docs/openclaw.md` diperbarui (format `roadmaps[]`, `roadmap_id`, alur topik baru, format pengingat).

**Acceptance criteria:**
- [x] `/context` & `/today` mengembalikan semua roadmap aktif (maks 3) beserta concepts/sesi/dueReviews masing-masing + field lama untuk terpilih; 404 saat tidak ada aktif.
- [x] Proposal OpenClaw menarget roadmap terpilih atau `roadmap_id` aktif eksplisit; roadmap non-aktif/tidak ada ditolak tanpa proposal pending.
- [x] `remind` merangkum semua roadmap aktif dalam blok terpisah; `context`/`today`/`remind` jalan via script terhadap dev Worker.

**Verification:**
- [x] `bun run test tests/integration.test.ts tests/multi-roadmap.test.ts` (tes baru 3 roadmap aktif, target proposal, visibilitas review selesai).
- [x] Script OpenClaw terhadap dev lokal: `context` menampilkan `selectedRoadmapId` + `roadmaps[]` (2 aktif setelah arsip; arsip tidak muncul); `today` `roadmaps[]` per roadmap; `remind` 2 blok terpisah; `propose` dengan `roadmap_id` tak ada mengembalikan error HTTP (bukan 400 validasi).

**Dependencies:** Task 39
**Files likely touched:** `src/worker/routes/integration.ts`, `src/shared/integration.ts`, `openclaw/skills/shinpoku/scripts/shinpoku.ts`, `openclaw/skills/shinpoku/SKILL.md`, `docs/openclaw.md`, `tests/integration.test.ts`
**Estimated scope:** Medium

### Task 43: Verifikasi lokal, e2e browser, dokumentasi

**Description:** Gate lokal lengkap; cek D1 production sebelum migrasi (jumlah goal aktif/arsip, migrasi diterapkan, status data); e2e `agent-browser` untuk multi-roadmap; perbarui README, GLOSSARY, tasks/plan.md, tasks/todo.md. Restore backup state D1 lokal setelah e2e agar data dev awal tetap utuh (dengan migrasi 0004).

**Acceptance criteria:**
- [x] Gate lokal hijau (`bun run lint`, `bun run typecheck`, `bun run test`, `bun run build`).
- [x] D1 production dicek: 1 goal aktif, 0 arsip, migrasi `0001`–`0003`; tidak ada >3 goal aktif (tidak ada arsip paksa).
- [x] E2E `agent-browser` alur multi-roadmap lulus (Today 3 kartu + pilih bebas, switcher + Selesai, chat tanya gabung/buat baru, goal ke-4 ditolak, arsip manual, auto-selesai via sesi AI nyata, OpenClaw context/today/remind).
- [x] Dokumentasi (README, GLOSSARY, tasks/plan.md, tasks/todo.md, docs/openclaw.md, SKILL.md) diperbarui.

**Verification:**
- [x] `bun run lint` (110 file bersih), `bun run typecheck`, `bun run test` (21 file / 155 tes lulus saat dijalankan sendiri), `bun run build` (sukses).
- [x] `agent-browser`: e2e lokal lengkap; catatan: percobaan membuat goal baru lewat UI gagal karena output AI tidak valid (bukan bug fitur multi-roadmap; goal generation tidak diubah) — alur goal baru + auto-select diuji lewat tes API mock.
- [x] Migrasi lokal `0004_multi_roadmap.sql` applied; state dev di-restore dari backup setelah e2e.

**Dependencies:** Task 39–42
**Files likely touched:** `README.md`, `GLOSSARY.md`, `tasks/plan.md`, `tasks/todo.md`, `docs/openclaw.md`, `openclaw/skills/shinpoku/SKILL.md`
**Estimated scope:** Medium

### Task 44: Deploy production multi-roadmap (25 Des 2026)

**Description:** Dengan konfirmasi pemilik: terapkan migrasi `0004_multi_roadmap.sql` ke D1 production `shinpoku` (aditif, aman untuk 1 goal aktif saat itu), deploy Worker baru, smoke test production (Access 302/200, export 200 tanpa secret + `finished_reason`/`selected_roadmap_id`, `/api/integration/context` & `/today` `roadmaps[]`, `POST /api/roadmap/propose` dengan `roadmap_id` non-aktif ditolak 404 dan concept tak ada 400 tanpa menambah proposal pending, `/api/roadmaps` active 1), sinkronkan `~/.openclaw/workspace/skills/shinpoku/SKILL.md` + `scripts/shinpoku.ts`, catat versi Worker + status di dokumen.

**Acceptance criteria:**
- [x] Migrasi `0004_multi_roadmap.sql` diterapkan di D1 production tanpa menghapus data (goals 1, roadmaps 1, concepts 13, sessions 3 tetap; 0 `finished_reason`; `d1_migrations` mencatat 0004 applied 25 Des 2026).
- [x] Worker production baru aktif (version `0d1db007-134f-4e66-aa1e-ea7a248d9bf4`); smoke test production lolos; skill OpenClaw tersinkron (hash SKILL.md + script sama); status dicatat.

**Verification:**
- [x] `cf d1 migrations apply 009da7fe-03be-4f33-9a8f-c7b0f9611496` → `0004_multi_roadmap.sql` ✅; query counts tetap.
- [x] `bun run deploy` → Worker `shinpoku` version `0d1db007-134f-4e66-aa1e-ea7a248d9bf4` deployed.
- [x] Smoke production via `.dev.vars.openclaw`: root tanpa Access 302, dengan service token 200; `/api/export` 200 `no-store` + CSP, tanpa secret/`_enc`, `finished_reason` ada, settings berisi `selected_roadmap_id` setelah `/context`; `/api/integration/context` 401 tanpa Bearer / 200 dengan Bearer (`selectedRoadmapId` + `roadmaps[]` 1 roadmap, 13 concepts, legacy fields); `/api/integration/today` 200 (`roadmaps[]` 1 item, sesi aktif, due 1); `/api/roadmaps` 200 (active 1, finished 0); propose `roadmap_id` tak ada 404 `roadmap_not_found` dan `concept_id` tak ada 400 `concept_not_found`, proposal pending tetap 0; script OpenClaw production `context`/`today`/`remind` OK (satu blok pengingat).
- [x] Salinan skill terpasang di `~/.openclaw/workspace/skills/shinpoku` disinkronkan (`SKILL.md` + `scripts/shinpoku.ts`, hash sama).
- [ ] Cron/chat_id OpenClaw tetap milik pemilik (belum didaftarkan; di luar deployment kode).

**Dependencies:** Task 43
**Files likely touched:** `README.md`, `tasks/plan.md`, `tasks/todo.md`, `openclaw/skills/shinpoku/SKILL.md`
**Estimated scope:** Medium (operasional, butuh konfirmasi user)

### Task 45: Hardening pembuatan goal dari AI (sumber duplikat & output terpotong)

**Description:** Saat tes UI nyata lokal, pembuatan goal Rust gagal `502 invalid_ai_output`: percobaan pertama `JSON jawaban AI tidak dapat di-parse` (output terpotong), percobaan berikutnya `Sumber duplikat pada konsep ke-3`. Perbaikan: `ROADMAP_MAX_TOKENS` 4096 → 6144; `ROADMAP_SYSTEM_PROMPT` menegaskan setiap URL hanya boleh muncul sekali dalam satu konsep; `validateRoadmapDraft` mendedupe URL duplikat dalam satu konsep sebelum validasi semantik (sumber tanpa URL riset tetap ditolak). Tes baru: dedupe sumber duplikat + penolakan URL karangan + prompt aturan unik; assertion `max_tokens` diperbarui ke 6144.

**Acceptance criteria:**
- [x] Output AI dengan URL sumber duplikat dalam satu konsep tidak menggagalkan pembuatan roadmap; URL unik dipertahankan sekali.
- [x] URL sumber yang tidak berasal dari hasil riset tetap ditolak validasi.
- [x] Pembuatan goal nyata lewat UI lokal berhasil setelah perbaikan.

**Verification:**
- [x] `bun run lint` (110 file), `bun run typecheck`, `bun run test` (21 file / 157 tes lulus), `bun run build`.
- [x] Tes nyata lokal: `POST /api/goals` dengan outcome "Bisa menulis CLI sederhana di Rust dari nol" → 201 (6 konsep) setelah perbaikan; lalu UI `agent-browser` isi Onboarding + AI nyata → pindah ke `/roadmap` heading "Menulis CLI Sederhana di Rust dari Nol" (5 konsep), roadmap baru otomatis terpilih, Today menampilkan 3 kartu, overflow 390px 0, error konsol kosong. State D1 lokal di-restore dari backup setelah tes.
- [x] Deploy production Worker `aa10b151-46a5-4a63-afbe-1c0f81877168`; smoke test production lolos (root tanpa Access 302 / service token 200; export 200 `no-store` tanpa secret; `/api/integration/context` 401 tanpa Bearer / 200 dengan `roadmaps[]` 1; `/today` 200 `roadmaps[]` 1; propose `roadmap_id` invalid 404).

**Dependencies:** Task 44
**Files likely touched:** `src/worker/services/roadmap.ts`, `src/worker/services/prompts.ts`, `src/worker/lib/roadmap-schema.ts`, `tests/goals-roadmap.test.ts`
**Estimated scope:** Small

### Task 46: Registrasi cron pengingat OpenClaw

**Description:** Daftarkan automation OpenClaw `shinpoku-reminder` di mesin pemilik: `openclaw automations add --name "shinpoku-reminder" --cron "0 7 * * *" --tz "Asia/Jakarta" --session isolated --command "<bun.exe> <installed skill>/scripts/shinpoku.ts remind" --command-cwd "<home>" --announce --channel telegram --to "<chat_id owner>"`; target Telegram memakai chat owner yang sudah ada di automation OpenClaw (`9117105379`), env production sudah tersedia di user environment. Tidak ada secret yang ditulis di repo/dokumen.

**Acceptance criteria:**
- [x] Automation `shinpoku-reminder` terdaftar di OpenClaw dengan jadwal harian 07:00 `Asia/Jakarta`, target Telegram owner, dan output `remind`.
- [x] Uji `openclaw automations run` mengembalikan `status ok`, output pengingat roadmap production, dan `delivered: true` ke Telegram.

**Verification:**
- [x] `openclaw automations list` memuat `shinpoku-reminder` (`cron 0 7 * * * @ Asia/Jakarta`, next run besok 07:00, `announce -> telegram:<chat owner>`).
- [x] `openclaw automations run fe43da3b-62ae-49ca-b017-250719ae86c0` → run `finished` status `ok`, exit code 0, summary pengingat "Belajar Processor dari Dasar hingga Memilih CPU" dengan due 1, delivered Telegram (`messageId 356`).

**Dependencies:** Task 44
**Files likely touched:** konfigurasi OpenClaw lokal (di luar repo), `docs/openclaw.md`, `openclaw/cron/reminders.example.yaml`
**Estimated scope:** Small (operasional di mesin pemilik)
