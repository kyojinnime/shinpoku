# Shinpoku

Aplikasi belajar harian personal (PWA) yang mengubah goal belajar menjadi roadmap, sesi harian, review terjadwal, dan pengingat Telegram lewat OpenClaw.

- Satu instance per orang, deploy sendiri di akun Cloudflare masing-masing (tanpa server pusat, tanpa multi-user).
- React 19 + Vite PWA, Cloudflare Worker (Hono + TypeScript), D1, Cloudflare Access (email OTP), service token untuk OpenClaw.
- AI: OpenCode Go (OpenAI-compatible) dengan fallback otomatis; adapter Anthropic Messages tersedia; key dienkripsi AES-GCM di D1.
- Riset web opsional via Tavily; tanpa key app tetap jalan dan AI tidak mengarang sumber.
- Tidak ada code runner, bot Telegram bawaan app, cron Worker, APK, atau pembayaran di v0.1.

Status: **Phase 0–9 (Ronde 5) selesai di lokal** — scaffold/CI/shell dua tema, D1 + enkripsi, Settings/provider, adapter AI + fallback + budget/usage, tes koneksi provider, riset Tavily opsional, generate roadmap + UI onboarding/Roadmap, review scheduler + sesi harian + penilaian AI + self-check + UI Today, **upgrade learning engine “belajar dulu, baru diuji”** (mini-lesson lazy per Concept + fallback, quick check, mastery dua gerbang teach-back + aplikasi, retry, review rotasi recall/aplikasi, feedback terstruktur, tutor chat berkonteks), **sumber referensi** (riset Tavily per Concept + verifikasi video YouTube via oEmbed, jenis sumber artikel/video, sumber di lesson/feedback/chat/Roadmap via `SourceList`, migrasi `0003_reference_sources.sql`), chat streaming + tools + proposal roadmap + UI chat, endpoint integrasi OpenClaw + skill/cron/script/CLI, export JSON, header keamanan + PWA/service worker, dan `bun run setup`.

**Phase 10 — Multi-roadmap (selesai & aktif di production):** maksimal **3 roadmap aktif** sekaligus (masing-masing tetap satu sesi per hari); `POST /api/goals` menolak goal ke-4 dengan 409 `active_roadmap_limit`; Today menampilkan kartu sesi untuk semua roadmap aktif dan bebas dipilih; Roadmap punya pengalih antar roadmap aktif, konsep **roadmap terpilih** untuk Chat, arsip manual dengan konfirmasi, dan bagian **Selesai** (read-only) berisi roadmap selesai otomatis (semua Concept `mastered`) maupun diarsipkan; review roadmap selesai berhenti ditagih tetapi data tetap tersimpan dan ikut export. Chat mengikuti roadmap terpilih, bertanya dulu untuk topik baru (“Gabung roadmap yang ada atau buat roadmap baru?”), memakai tool `open_onboarding` untuk membuka Onboarding terisi, dan proposal chat/OpenClaw menarget roadmap terpilih/`roadmap_id` yang benar. OpenClaw `context`/`today` mengembalikan semua roadmap aktif (`roadmaps[]`) dan pengingat Telegram merangkum semuanya. Migrasi `0004_multi_roadmap.sql` sudah diterapkan di D1 lokal dan production; gate lokal hijau (lint 110 file, typecheck, 21 file/155 tes, build).

Repo GitHub public: `https://github.com/kyojinnime/shinpoku` (CI hijau). **Production aktif** di `https://shinpoku.zeniku-kyojinnime.workers.dev` di belakang Cloudflare Access (login One-time PIN untuk pemilik; service token `OpenClaw` untuk mesin) dengan D1 production `shinpoku` yang sudah dimigrasi `0001`–`0004` (`0004_multi_roadmap.sql` diterapkan 25 Des 2026); Worker versi `aa10b151-46a5-4a63-afbe-1c0f81877168` membawa learning engine "belajar dulu, baru diuji", sumber referensi (riset per Concept + video YouTube + sumber chat), proposal roadmap wajib UUID konsep, multi-roadmap maks 3 aktif, dan hardening output goal (max token 6144 + dedupe sumber duplikat). Smoke test production lolos (tanpa Access 302; dengan service token root 200; export 200 `no-store` + CSP, tanpa secret/`_enc`, memuat `finished_reason`; integrasi `context` 401 tanpa Bearer / 200 dengan Bearer + `selectedRoadmapId` + `roadmaps[]` 1 roadmap/13 concepts; `today` 200 + `roadmaps[]` sesi aktif; `/api/roadmaps` 200 active 1; `POST /roadmap/propose` `roadmap_id` tak ada 404 `roadmap_not_found` dan concept tak ada 400 `concept_not_found` tanpa menambah proposal pending; script OpenClaw `context`/`today`/`remind` production 200 dengan blok pengingat roadmap). Data production tetap milik pemilik: isi provider AI + API key di Pengaturan lalu buat goal di Onboarding bila belum. Skill OpenClaw di `~/.openclaw/workspace/skills/shinpoku` sudah disinkronkan dengan `SKILL.md` + `scripts/shinpoku.ts` multi-roadmap; kredensial production untuk script OpenClaw ada di `.dev.vars.openclaw` (lokal, tidak di-commit). Cron Telegram `shinpoku-reminder` sudah didaftarkan di OpenClaw (harian 07:00 `Asia/Jakarta`) dan uji `automations run` berhasil mengirim pengingat.

## Fitur

- **Onboarding & roadmap**: goal → roadmap berversi dengan konsep, objective terukur, prasyarat, alasan, kriteria mastery, dan sumber; AI generate JSON tervalidasi (retry sekali, `max_tokens` 6144; URL sumber duplikat dalam satu Concept didedupe otomatis). Riset Tavily opsional menyertakan artikel dan video YouTube terverifikasi (oEmbed) sebagai sumber berjenis `article`/`video`. Maksimal **3 roadmap aktif**; goal ke-4 ditolak 409 `active_roadmap_limit` dengan pesan "Selesaikan atau arsipkan salah satu roadmap dulu." Roadmap baru otomatis menjadi roadmap terpilih.
- **Multi-roadmap harian (Phase 10)**: Today menampilkan kartu "Sesi hari ini" untuk semua roadmap aktif (maks 3), masing-masing satu sesi per hari dan bebas dipilih urutannya. Halaman Roadmap punya pengalih antar roadmap aktif, penanda **roadmap terpilih** (dipakai Chat), arsip manual dengan konfirmasi, dan bagian **Selesai** read-only untuk roadmap selesai/arsip. Roadmap otomatis selesai saat semua Concept `mastered`; roadmap selesai/arsip keluar dari Today dan review-nya berhenti ditagih, tetapi data tetap tersimpan dan ikut export JSON.
- **Sumber per Concept (ronde 5)**: riset Tavily lazy sekali per Concept saat mini-lesson pertama dibuat (query artikel dari judul + objective, plus query video YouTube) dengan bukti `researched_at`; sumber digabung tanpa duplikat, video hanya referensi tontonan (tidak dikutip ke lesson), lesson/feedback menampilkan `SourceList` dengan badge Artikel/Video; tanpa Tavily atau gagal riset, UI menampilkan "Sumber tidak tersedia" dan AI tidak mengarang sumber.
- **Chat dengan sumber nyata**: tool `search_web` mengumpulkan maksimal 5 sumber unik per pesan, disimpan di `chat_messages.sources`, ditampilkan di balasan asisten dan riwayat — bukan hasil ekstraksi teks AI.
- **Sesi harian — belajar dulu, baru diuji**: satu sesi per roadmap aktif per hari; review due campuran `recall`/`application` (interleaved, maks 10) → mini-lesson lazy per Concept (tujuan, penjelasan, contoh benar langkah demi langkah, miskonsepsi, quick check, sumber) → quick check berulang tanpa skor → teach-back (2 percobaan, retry dengan re-teach sudut berbeda) → tugas aplikasi (2 percobaan) → umpan balik AI terstruktur (`what_right`, `what_wrong`, `explanation`, `reference_answer`, `next_step`).
- **Mastery dua gerbang**: Concept `mastered` hanya jika teach-back **dan** tugas aplikasi lulus (skor ≥3/4). Gagal teach-back dua kali → `learning` dan besok memakai sudut penjelasan berbeda; gagal aplikasi saja → besok ringkasan + tugas aplikasi baru tanpa mengulang seluruh lesson. Fallback self-check tetap ada untuk kedua gerbang; mini-lesson fallback jujur dipakai saat AI gagal dan dicoba di-upgrade pada sesi berikutnya.
- **Review terjadwal**: interval 1, 3, 7, 14, 30, 60 hari; jenis bergiliran `recall` (1/7/30) dan `application` (3/14/60). Lulus naik satu tingkat; gagal reset 1 hari. Satu Review Item per Concept; prompt diambil dari mini-lesson (fallback item lama untuk Concept lama).
- **Tutor chat berkonteks**: tombol “Tanya tutor” di lesson/feedback/gagal membawa snapshot Concept, ringkasan lesson, soal, jawaban, dan feedback ke Chat; chat tidak mengubah syarat mastery.
- **Chat in-app**: streaming SSE, konteks ringkasan bergulir + 10 pesan terakhir + roadmap aktif; mengikuti **roadmap terpilih**. Tool `search_web`, `fetch_page`, `propose_roadmap_update` (target roadmap terpilih), dan `open_onboarding` (membuka Onboarding dengan outcome terisi setelah pemilik memilih buat roadmap baru dan slot < 3); maks 3 langkah tool/pesan, `search_web` maks 2/pesan. Untuk topik baru (“mau belajar X”) AI bertanya dulu “Gabung roadmap yang ada atau buat roadmap baru?”; jika 3 roadmap aktif, AI menyuruh menyelesaikan/mengarsipkan salah satu dulu.
- **Proposal roadmap**: usulan dari chat atau Telegram disimpan `pending`; Terapkan menaikkan versi roadmap, Tolak tidak mengubah apa pun. Perubahan isi Concept menghapus cache lesson dan bukti teach-back-nya; reorder tidak menghapus cache. AI/OpenClaw wajib memakai UUID konsep (ditampilkan di konteks); patch divalidasi saat proposal dibuat sehingga ID posisi/nomor urut ditolak lebih awal. Proposal chat menarget roadmap terpilih; endpoint OpenClaw menerima `roadmap_id` opsional (fallback roadmap terpilih). Proposal pending otomatis ditolak saat roadmap selesai/diarsipkan; approve/create untuk roadmap non-aktif ditolak.
- **Provider & budget**: multi-provider dengan prioritas + fallback, harga model bisa diedit, budget cap bulanan (peringatan 80%, blokir 100%), catat usage tiap panggilan termasuk purpose `lesson`.
- **Integrasi OpenClaw**: `/api/integration/*` dengan Bearer `INTEGRATION_TOKEN` (timing-safe) + rate limit 60/menit; `GET /context` dan `GET /today` memuat semua roadmap aktif (`roadmaps[]`, maks 3) beserta concepts/due/sesi masing-masing + field lama untuk roadmap terpilih + `selectedRoadmapId`; `POST /roadmap/propose` menerima `roadmap_id` opsional; pengingat Telegram merangkum satu blok per roadmap aktif (atau "Belum ada roadmap aktif."). Chat Telegram masuk timeline dengan badge Telegram; skill, contoh cron, dan CLI di `openclaw/` — panduan di [docs/openclaw.md](docs/openclaw.md).
- **Privasi**: key API tidak pernah dikirim balik ke browser; export data JSON tanpa secret. Temuan audit keamanan yang belum diperbaiki dicatat di [docs/security-backlog.md](docs/security-backlog.md).

## Arsitektur singkat

```
Browser (PWA React + Vite) ──/api/*──▶ Cloudflare Worker (Hono)
                                           ├─ D1 (goals, roadmaps, concepts,
                                           │      concept_lessons, sessions,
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

- **Budget**: cap bulanan default $5 (bisa diubah di Pengaturan), peringatan di 80%, panggilan AI diblokir di 100%. Setiap panggilan AI tercatat di `usage_records` (token + estimasi biaya berdasarkan harga model di provider), termasuk pembuatan mini-lesson (`lesson`) dan penilaian (`feedback`).
- **OpenCode Go**: jika memakai langganan Go, biaya tambahan app $0 tetapi limit Go dibagi dengan OpenClaw. Fallback otomatis ke provider aktif lain dengan prioritas berikutnya bila provider gagal.
- **Tavily**: gratis 1.000 credit/bulan; tanpa key riset web `available:false` dan AI diminta jujur tidak punya akses web. Riset per Concept memakai 1 pencarian artikel + 1 pencarian video (plus maks 3 halaman) sekali per Concept saat mini-lesson pertama dibuat, dan pencarian chat memakai jatah `search_web` (maks 2/pesan).
- **Privasi**: API key AI dan key Tavily dienkripsi AES-GCM (kunci turunan `APP_SECRET`) di D1, tidak pernah dikirim ke browser; export `/api/export` mengecualikan ciphertext, key, token, dan secret.

## Troubleshooting

- **`bun run dev` gagal / port terpakai**: hentikan proses lama di port 5173, lalu jalankan ulang. Di Windows, cek `Get-NetTCPConnection -LocalPort 5173`.
- **D1 lokal kosong / `no such table`**: jalankan `bun run dev` sekali agar state Miniflare terbentuk, hentikan, lalu `bun run db:migrate:local`.
- **`cf` tidak jalan di Bun**: pakai `npx cf ...` atau script `bun run ...` yang memanggil `cf` lewat Node.
- **HTTP 401 di `/api/integration/*`**: periksa `INTEGRATION_TOKEN`; di production pastikan header `CF-Access-Client-Id` dan `CF-Access-Client-Secret` ikut dikirim.
- **HTTP 429**: rate limit endpoint (integrasi 60/menit, chat 30/menit); tunggu sesuai `Retry-After`.
- **Chat menjawab tanpa riset**: isi Tavily API key di Pengaturan; tanpa itu tool `search_web` mengembalikan `available:false`.
- **"Sumber tidak tersedia" di lesson/Concept**: Concept itu belum/tidak mendapat sumber saat riset per Concept (Tavily belum diisi, hasil kosong, atau gagal); riset tidak diulang otomatis karena `researched_at` sudah terisi. Concept baru akan diriset saat sesi pertamanya dibuka.
- **Proposal roadmap gagal `concept_not_found` / "tidak ada di roadmap"**: pastikan `concept_id`/`after_concept_id` memakai UUID konsep dari konteks (bagian `(id: ...)` di chat atau `concepts[]` pada roadmap target di OpenClaw), bukan nomor urut posisi. Proposal pending lama yang berisi angka harus ditolak lalu diusulkan ulang.
- **Goal ke-4 ditolak `409 active_roadmap_limit`**: maksimal 3 roadmap aktif; selesaikan (semua Concept mastered) atau arsipkan salah satu roadmap lewat halaman Roadmap dulu.
- **Proposal ditolak `409 roadmap_not_active` / `404 roadmap_not_found`**: target roadmap sudah selesai/diarsipkan atau `roadmap_id` bukan roadmap aktif; pilih roadmap aktif dari `GET /api/roadmaps` / `context.roadmaps[]`.
- **Today/OpenClaw 404 `roadmap_not_found` padahal punya roadmap selesai**: roadmap selesai/arsip tidak muncul di Today (memang berhenti ditagih); buka halaman Roadmap bagian **Selesai** atau buat goal baru.
- **Goal gagal `502 invalid_ai_output`**: AI mengembalikan JSON tidak valid/terpotong setelah 2 percobaan. Coba kirim ulang; output roadmap kini memakai `max_tokens` 6144 dan sumber duplikat dalam satu Concept didedupe otomatis.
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
docs/                dokumentasi (openclaw.md, security-backlog.md)
tasks/               rencana & daftar tugas
cloudflare.config.ts konfigurasi Worker, D1, assets, secrets (cf CLI 1.0)
```

## Lisensi

MIT — lihat `LICENSE`. Font Satoshi oleh Indian Type Foundry (Fontshare, ITF Free Font License); JetBrains Mono (SIL OFL).
