# Shinpoku — Prompt & Brief

> **Nama:** Shinpoku (sudah dipilih). **Nama repo:** `kyojinnime/shinpoku`. **Bahasa UI:** Bahasa Indonesia. Arah visual belum dikunci — user minta contoh dulu untuk direview.
> **Status:** hasil diskusi yang sudah dikunci. File ini adalah sumber konteks untuk agent baru di folder lain.
> **Cara pakai:** copy prompt di bagian 1 ke agent baru, lalu agent wajib membaca seluruh file ini dan tetap melakukan grilling untuk detail yang belum diputuskan.

---

## 1. Prompt siap tempel

```text
/grill-with-docs saya mau bikin web app personal bernama "Shinpoku" (進歩 + ku, "kemajuanku"), yaitu aplikasi belajar harian yang mengubah goal belajar menjadi roadmap, sesi belajar harian, review terjadwal, dan pengingat lewat Telegram/OpenClaw. Fokus awal topik coding/tech, tetapi AI boleh riset web untuk materi terbaru dan menyusun path sendiri. Fitur utamanya: goal dan roadmap dengan prasyarat, alasan, kriteria mastery, dan sumber; sesi harian (recall item jatuh tempo, satu konsep, tugas/teach-back, umpan balik AI, lalu jadwalkan review); chat bebas di aplikasi dan Telegram; pengaturan provider AI dan model; dashboard token dan estimasi biaya; budget cap lokal; integrasi OpenClaw. Tidak perlu code runner, bot Telegram bawaan app, cron Worker, APK, multi-user, atau pembayaran di v0.1.

PENTING: sebelum menjawab atau mengoding, baca file `shinpoku-brief.md` di folder ini sampai habis. File itu berisi keputusan yang sudah dikunci, arsitektur, batasan, dan risiko. Setelah membacanya, jangan langsung implementasi. Mulai dengan grilling saya untuk detail yang belum diputuskan (bahasa UI, arah visual/font/warna, onboarding, detail prompt AI, dan lain-lain). Setiap keputusan baru dicatat di file itu atau di GLOSSARY/ADR repo. Baru setelah saya bilang sepakat, susun rencana implementasi dan mulai.

- arsitektur: satu instance personal per orang; setiap orang deploy sendiri di akun Cloudflare masing-masing. Tidak ada server pusat dan tidak ada multi-user.
- pakai PWA React + Vite (static assets), Cloudflare Worker dengan Hono + TypeScript, D1 untuk database, Cloudflare Access (email OTP) untuk login pemilik, dan service token untuk OpenClaw. Tanpa domain; pakai workers.dev.
- AI: coba OpenCode Go API dulu (base URL dan API key dari OpenCode Console; kirim User-Agent sendiri dan session ID stabil), fallback ke kredit pay-as-you-go (OpenCode Console/OpenRouter/Anthropic API). Buat dua adapter: OpenAI-compatible dan Anthropic Messages. Provider, model, base URL, dan API key bisa diganti dari Settings. API key disimpan terenkripsi AES-GCM di D1 dengan APP_SECRET dan tidak pernah dikembalikan ke browser.
- riset web: Tavily opsional (1.000 credit gratis per bulan). Kalau key tidak ada, app tetap jalan tanpa riset. Satu pintu riset untuk app dan Telegram lewat endpoint integrasi.
- OpenClaw-first: OpenClaw memegang Telegram, cron pengingat, dan chat Telegram. OpenClaw tetap menjawab dengan model OpenCode Go-nya sendiri, tetapi memakai tool app: /context, /research, /chat-log, /roadmap/propose. App tidak punya bot Telegram atau Cron sendiri di v0.1.
- budget cap lokal default $5/bulan; peringatan di 80%, stop panggilan AI di 100%. Catat token usage setiap panggilan.
- tugas coding: saya menjalankan kode di komputer sendiri, lalu menempel kode/output ke app untuk dinilai AI. Tidak ada eksekusi kode di server.
- repo GitHub public (open-source) dengan README dan `bun run setup` (script yang sama bisa dipanggil dengan `npm run setup`); jangan commit secret. Sertakan CI typecheck/test/build dan lisensi MIT.
- gunakan `bun` sebagai package manager dan script.
- gunakan Context7 untuk referensi library/API terbaru sebelum menulis kode; jangan mengandalkan ingatan.
- gunakan Ultracite + Biome untuk lint/format.
- bila GitHub/Cloudflare MCP tidak works, arahkan ke `wrangler` dan `gh` CLI, bantu setup sampai tuntas.
- setup semaksimal mungkin untuk saya (scaffold, D1 migration, secrets, deploy, Access, OpenClaw skill/cron), tetapi jangan pernah meminta atau menulis secret ke file yang di-commit.
- e2e test dan verifikasi visual pakai skill `agent-browser`.

Skill yang wajib dipertimbangkan dan dipakai:
- Proses: `grill-with-docs` (wajib di awal; di dalamnya ada `grilling` + `domain-modeling`), `planning-and-task-breakdown`, `test-driven-development`, `systematic-debugging`, `code-review-and-quality`, `verification-before-completion`, `security-and-hardening`.
- UI: `frontend-design`, `frontend-ui-engineering`, `mobile-native`, `web-perf`.
- Cloudflare: `cloudflare:cloudflare`, `cloudflare:workers-best-practices`, `cloudflare:workers-development`, `cloudflare:wrangler`, `cloudflare:cloudflare-app-bootstrap`, `cloudflare:frameworks-on-cloudflare`.
- Lain: `context7` (dokumentasi library), `agent-browser` (e2e/visual), `git-workflow-and-versioning` (branch/commit).
- Jika suatu skill tidak tersedia di harness, pakai padanan terdekat dan catat di rencana.

Mulai dengan membaca `shinpoku-brief.md`, lalu grill saya.
```

---

## 2. Keputusan yang sudah dikunci

### Produk

- **Bentuk:** web app personal untuk belajar harian; satu instance per orang, di-deploy sendiri di akun Cloudflare masing-masing. Tidak ada server pusat, tidak ada multi-user, tidak ada data bersama.
- **Topik awal:** coding/tech. AI boleh riset web untuk materi terbaru dan menyusun path sendiri.
- **Fitur v0.1:**
  - Goal dan roadmap dengan prasyarat, alasan, kriteria mastery, dan sumber.
  - Sesi harian: recall item jatuh tempo → satu konsep → tugas/teach-back → umpan balik AI → jadwalkan review.
  - Review terjadwal dengan interval sederhana.
  - Chat bebas di aplikasi dan Telegram.
  - Settings: provider AI, model, base URL, API key, Tavily key, budget.
  - Dashboard token dan estimasi biaya.
  - Budget cap lokal.
  - Integrasi OpenClaw: API, skill, contoh cron.
  - PWA installable di `workers.dev`.
- **Belum ada di v0.1:** bot Telegram bawaan app, cron di Worker, APK, code runner, multi-user, pembayaran, push notification.
- **Tugas coding:** user menjalankan kode di komputernya sendiri, lalu menempel kode/output ke app untuk dinilai AI. Tidak ada eksekusi kode di server.
- **Chat bebas:** ada di app dan Telegram; bisa riset dan mengusulkan perubahan roadmap.
- **Repo:** GitHub public, open-source, lisensi MIT. Nama repo: `shinpoku`.
- **Distribusi:** README + `bun run setup` (script `setup` yang sama bisa dipanggil dengan `npm run setup`).

### Arsitektur

```text
Browser/HP — PWA (React + Vite, static assets)
        │
        ▼
Cloudflare Access — email OTP, hanya email pemilik
        │
        ▼
Cloudflare Worker (Hono + TypeScript)
  ├─ Static PWA (gratis, unlimited)
  ├─ /api/goals, /api/roadmap, /api/today, /api/reviews
  ├─ /api/chat (streaming, tools)
  ├─ /api/research (Tavily opsional + fetch halaman)
  ├─ /api/settings (provider/model/key terenkripsi)
  ├─ /api/usage (token + estimasi biaya)
  └─ /api/integration/* (Bearer token untuk OpenClaw)
        │
        ├─ AI adapter:
        │    ├─ OpenAI-compatible → OpenCode Go / Console / OpenRouter
        │    └─ Anthropic Messages → Claude API
        ├─ Tavily (opsional)
        └─ D1 (SQLite pribadi)

OpenClaw di komputer user
  ├─ Telegram chat (agent + model OpenCode Go)
  ├─ Cron → GET /today → announce ke Telegram
  └─ Skill "belajar":
       GET  /context
       POST /research          → pakai Tavily milik app
       POST /chat-log          → simpan riwayat Telegram ke app
       POST /roadmap/propose   → usulkan perubahan path
```

- **OpenClaw-first:** OpenClaw memegang Telegram, cron pengingat, dan chat Telegram. App tidak punya bot Telegram atau Cron Trigger sendiri di v0.1.
- **Jadwal pengingat** diatur di cron OpenClaw, bukan di Settings app.
- **Tanpa OpenClaw:** app tetap jalan sebagai PWA dengan chat in-app, tetapi tidak ada pengingat Telegram.
- **Login pemilik:** Cloudflare Access (email OTP) di `workers.dev`; gratis sampai 50 user di Zero Trust Free. Kadang Cloudflare meminta metode pembayaran saat aktivasi Zero Trust, tetapi free plan tidak menagih.
- **OpenClaw:** memakai Access service token; Worker tetap memverifikasi `INTEGRATION_TOKEN` di endpoint integrasi.
- **Tanpa domain:** cukup `*.workers.dev`; cocok untuk personal/hobby.

### AI provider

- **Prioritas:** coba **OpenCode Go API** dulu dengan API key dari OpenCode Console.
  - Go adalah langganan bulanan (Go $10/bulan, Go Plus $40/bulan) dengan limit 5 jam, mingguan, dan bulanan.
  - API Go ada di `https://opencode.ai/inference/go` (protocol-specific: `/openai/v1`, `/anthropic/v1`, dll).
  - Go ditujukan untuk traffic coding agent: perlu User-Agent sendiri dan session ID stabil lewat header `x-opencode-session` (sesuai docs Go); daftar model: `GET https://opencode.ai/inference/go/v1/models` atau halaman Console Go. Aplikasi belajar bukan coding agent yang divalidasi resmi, jadi ini **best-effort**.
  - Login langganan di aplikasi OpenCode tidak otomatis mengautentikasi aplikasi luar; buat personal API key di OpenCode Console.
  - Kalau app ditolak atau tidak stabil, fallback ke kredit pay-as-you-go (OpenCode Console models, OpenRouter, atau Anthropic API).
- **Telegram via OpenClaw:** memakai OpenCode Go (OpenClaw sudah mendukung provider `opencode-go`). Limit Go dibagi bersama dengan app kalau keduanya memakai key yang sama.
- **Dua adapter:**
  - OpenAI-compatible: OpenCode Go, OpenCode Console, OpenRouter, provider lain.
  - Anthropic Messages: Claude API atau endpoint Anthropic-compatible.
- **Preset awal:**
  - OpenCode Go: base `https://opencode.ai/inference/go`, protocol sesuai model.
  - OpenCode Console (pay-as-you-go, dulu Zen): base `https://opencode.ai/inference` (endpoint OpenAI-compatible: `https://opencode.ai/inference/openai/v1`; adapter menormalkan base URL).
  - OpenRouter: base `https://openrouter.ai/api/v1`.
  - Anthropic API: base `https://api.anthropic.com`.
- Provider, model, base URL, dan API key bisa diganti dari Settings.
- **API key disimpan terenkripsi AES-GCM di D1** dengan `APP_SECRET`; tidak pernah dikembalikan ke browser (hanya versi tersamar). `APP_SECRET` adalah Worker secret.

### Riset web

- **Tavily opsional.** Gratis 1.000 credit/bulan, tanpa kartu kredit; basic search 1 credit, extract 1 credit per 5 URL, advanced 2 credit.
- Kalau key Tavily tidak diisi, app tetap jalan tanpa riset web; AI hanya memakai pengetahuan model + URL yang ditempel user, dan tidak boleh mengklaim “materi terbaru”.
- **Satu pintu riset** untuk app dan Telegram lewat `POST /api/integration/research`.
- Alur riset: AI membuat query → Tavily search → Worker mengambil 2–3 halaman resmi (docs, GitHub, MDN, release notes) → AI menyusun jawaban/roadmap dengan sitasi.
- Simpan `sources` (URL, judul, publisher, `fetched_at`, kutipan); tampilkan sitasi; utamakan dokumentasi resmi; jangan mengarang URL.
- Batasi riset: 3–5 search per roadmap, 1–2 search per pertanyaan chat; maksimal 3–4 langkah tool per pesan.

### OpenClaw integration contract

Semua endpoint `/api/integration/*` memerlukan `Authorization: Bearer <INTEGRATION_TOKEN>` dan lewat Access service token.

| Endpoint                           | Method | Fungsi                                                                                                                    |
| ---------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------- |
| `/api/integration/context`         | GET    | Goal aktif, ringkasan roadmap, konsep sekarang, review due, progres terbaru, status budget                                |
| `/api/integration/today`           | GET    | Ringkasan sesi hari ini untuk di-announce ke Telegram (topik, alasan, kriteria mastery, link PWA)                         |
| `/api/integration/research`        | POST   | Riset lewat Tavily + fetch halaman; mengembalikan hasil + sitasi; `{ available: false }` kalau Tavily tidak dikonfigurasi |
| `/api/integration/chat-log`        | POST   | Menyimpan pesan Telegram (channel `telegram`) ke `chat_messages` agar bisa diringkas untuk chat in-app                    |
| `/api/integration/roadmap/propose` | POST   | Menyimpan usulan perubahan roadmap sebagai proposal; user approve/undo di app                                             |
| `/api/integration/chat`            | POST   | Opsional; meneruskan chat ke AI app. Tidak dipakai default karena bikin dobel model                                       |

- OpenClaw chat memakai agent + model OpenCode Go miliknya sendiri, lalu memanggil tool app di atas.
- Riwayat chat Telegram disimpan lewat `chat-log`; chat in-app memakai ringkasan/10 pesan terakhir, bukan seluruh riwayat.
- Skill OpenClaw dan contoh cron disimpan di repo (mis. `openclaw/skills/shinpoku/SKILL.md` + script).

### Data model (D1)

| Tabel                   | Isi utama                                                                                                   |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| `goals`                 | Judul, outcome, level awal, menit/hari, hari/minggu, status                                                 |
| `roadmaps`              | Goal, versi, status, ringkasan, waktu approve                                                               |
| `concepts`              | Judul, kenapa penting, kriteria mastery, urutan, status (locked/available/learning/mastered)                |
| `concept_prerequisites` | Relasi prasyarat antar konsep                                                                               |
| `sources`               | URL, judul, publisher, `fetched_at`, kutipan                                                                |
| `concept_sources`       | Relasi konsep ↔ sumber                                                                                      |
| `sessions`              | Goal, tanggal lokal, status, konsep, konten sesi (JSON), waktu selesai                                      |
| `review_items`          | Konsep, prompt, rubrik/jawaban acuan, `due_at`, interval, reps, lapses, hasil terakhir                      |
| `session_answers`       | Jawaban user, umpan balik AI, skor, waktu                                                                   |
| `chat_messages`         | Channel (`app`/`telegram`), role, konten, waktu                                                             |
| `roadmap_proposals`     | Roadmap, channel asal, patch, status, waktu                                                                 |
| `settings`              | Provider aktif, model, base URL, API key terenkripsi, Tavily key terenkripsi, harga model, budget           |
| `usage_records`         | Tujuan panggilan (roadmap/session/feedback/chat/research), model, token input/output, estimasi biaya, waktu |

### Learning engine

- **Sesi harian default ±20 menit** (bisa diubah saat membuat goal):
  1. Recall item yang jatuh tempo (dicampur antar konsep).
  2. Satu konsep baru + kenapa penting + contoh.
  3. Tugas atau teach-back (“jelaskan dengan kata sendiri”).
  4. Umpan balik AI berbasis rubrik.
  5. Jadwalkan review berikutnya.
- **Intervals:** 1, 3, 7, 14, 30, 60 hari. Gagal → reset ke 1 hari; lulus → naik satu tingkat. Tidak perlu FSRS di v0.1.
- **Mastery:** “selesai” hanya jika ada bukti pemahaman (jawaban/teach-back/tugas), bukan ceklis baca. Kalau AI gagal menilai, user bisa self-check memakai rubrik.
- **Interleaving:** item review dicampur antar konsep; pembelajaran konsep baru tetap terfokus (blocked).
- **Dasar bukti:**
  - Retrieval practice, spacing, interleaving: meta-analisis 2026 di kelas nyata (g = 0,37; 0,20; 0,40).
  - Spaced retrieval vs massed: g = 0,74; interval melebar vs seragam tidak berbeda signifikan.
  - AI tutoring: efektif kalau terstruktur dan engaging (RCT Harvard 2025); gain kecil kalau user jarang memakai (studi Khanmigo 2 tahun, 2026); chatbot tailored > generik (RCT 2026).
  - Reminder/implementation intentions membantu kepatuhan, tetapi bukan sulap; satu pengingat tepat waktu lebih baik daripada spam.

### AI behavior

- **Roadmap:** AI mengusulkan konsep, prasyarat, alasan, kriteria mastery, dan sumber. Output JSON tervalidasi; retry sekali kalau tidak valid.
- **Sesi:** dibuat _lazy_ saat user membuka app; hari yang terlewat tidak di-generate.
- **Penilaian:** rubrik + umpan balik spesifik; bukan sekadar benar/salah.
- **Chat tools:** `search_web`, `fetch_page`, `propose_roadmap_update`. Perubahan roadmap disimpan sebagai proposal/versi; perubahan besar minta konfirmasi, perubahan kecil bisa auto-apply dengan undo.
- **Konteks chat:** 10 pesan terakhir + ringkasan bergulir + potongan roadmap yang relevan; jangan kirim seluruh riwayat.
- **Tanpa riset:** AI harus jujur bahwa tidak ada akses web; jangan mengarang sumber.
- **Budget:** sebelum panggilan AI, cek total estimasi bulan berjalan; kalau melewati cap, blokir panggilan dan tampilkan pesan. Setelah panggilan, catat `usage` aktual (atau estimasi kalau provider tidak mengembalikan usage saat streaming).
- **Harga model** disimpan di Settings (input/output per 1 juta token), bisa diedit user.

### Keamanan

- Cloudflare Access di edge untuk seluruh Worker (`workers.dev`, preview, custom domain kalau ada).
- Service token Access untuk OpenClaw; `INTEGRATION_TOKEN` tetap diverifikasi di Worker untuk endpoint `/api/integration/*`.
- API key AI dan Tavily dienkripsi AES-GCM; `APP_SECRET` dan `INTEGRATION_TOKEN` disimpan sebagai Worker secret.
- Jangan pernah commit `.dev.vars`, secret, atau API key; jangan log secret.
- Validasi input di trust boundary; rate limit endpoint integrasi; CORS same-origin; CSP.
- Service worker PWA tidak boleh meng-cache halaman login Access atau response API; cache hanya aset statis.
- Karena single-tenant, tidak ada sistem akun multi-user; pemilik = satu email di kebijakan Access.

### Biaya

| Aktivitas             | Token input | Token output | Frekuensi       |
| --------------------- | ----------: | -----------: | --------------- |
| Bikin roadmap + riset |     ~15.000 |       ~2.500 | sekali per goal |
| Sesi harian           |      ~4.000 |       ~1.000 | 1×/hari         |
| Umpan balik jawaban   |      ~2.500 |         ~600 | 1×/hari         |
| Chat                  |      ~3.000 |         ~500 | per pesan       |

- **Normal:** 1 roadmap + 30 sesi + 30 feedback + 150 chat/bulan ≈ 0,66 juta token input + 0,13 juta token output.
- **Berat:** chat 20 pesan/hari ≈ 2,0 juta token input + 0,35 juta token output.
- Contoh biaya bulanan dengan harga resmi Claude (Des 2026): Haiku 5.5 (0,10/0,50) ≈ $0,13–0,38; Sonnet 5.6 (2/10) ≈ $2,60–7,50; Opus 5.6 (4/20) ≈ $5,15–15,05.
- Kalau OpenCode Go API bekerja, biaya tambahan app $0 (masih dalam langganan Go; limit Go dibagi dengan OpenClaw).
- Tavily gratis 1.000 credit/bulan; pemakaian normal <100 credit.
- Budget cap lokal default $5/bulan; peringatan 80%; stop 100%. Mulai dengan kredit $5 kalau butuh fallback.

### Stack, repo, dan deployment

- **Bahasa:** TypeScript.
- **Frontend:** React + Vite PWA; static assets di Worker.
- **Backend:** Hono di Cloudflare Worker; D1 dengan migrasi SQL; mulai tanpa ORM.
- **Package manager:** `bun` (script `setup` juga bisa dipanggil lewat `npm run setup`).
- **Lint/format:** Ultracite + Biome.
- **Test:** Vitest + Cloudflare Workers test pool untuk logika inti (review scheduler, budget cap, auth integrasi); e2e/verifikasi visual pakai skill `agent-browser`.
- **CI:** GitHub Actions — typecheck, test, build.
- **Lisensi:** MIT.
- **Repo:** public `shinpoku`.
- **Setup:** README + `bun run setup` (generate secret, buat/migrasi D1, cetak langkah Access dan OpenClaw). Jangan commit secret.
- **Fallback tooling:** kalau GitHub/Cloudflare MCP tidak works, pakai `cf` CLI 1.0 (former: `wrangler`) dan `gh` CLI.
- **Setup maximal:** scaffold, D1 migration, secrets, deploy, Access, OpenClaw skill/cron dibantu semaksimal mungkin; tetap minta konfirmasi untuk langkah yang mengubah akun/uang.

### Urutan build

1. Scaffold repo + skema D1 + Settings + AI adapter + usage/budget. **Tes API key OpenCode Go di tahap ini.**
2. Riset Tavily + generate roadmap + UI roadmap.
3. Sesi harian + review scheduler + penilaian AI + UI Today.
4. Chat in-app + tool riset + proposal perubahan roadmap.
5. Endpoint integrasi OpenClaw + skill + contoh cron + chat-log.
6. PWA polish, tes, README, CI.

---

## 3. Keputusan hasil grilling

### Sudah dikunci (Ronde 1)

- **Repo:** `github.com/kyojinnime/shinpoku`, public, akun pribadi, lisensi MIT.
- **Bahasa UI:** Bahasa Indonesia saja; istilah teknis Inggris yang lazim (review, mastery, recall, roadmap) tetap dipakai. AI coach membalas dalam bahasa user (default Indonesia). Kode, identifier, komentar, dan commit dalam English.
- **Onboarding goal:** satu layar, 4 isian — outcome, level awal (pemula / pernah belajar / paham dasar), menit/hari (default 20), hari/minggu (default 5). Judul goal di-generate AI dan bisa diedit; submit → langsung generate roadmap (progress ±15–40 detik) → layar Today. Tanpa deadline.
- **AI coach:** tutor teliti tapi suportif, bukan cheerleader. Skor rubrik 1–4 (1 belum paham, 2 masih goyah, 3 cukup, 4 mahir); lulus/naik tingkat jika ≥3. Umpan balik 2–4 kalimat spesifik: yang benar, yang keliru/kurang, jawaban acuan ringkas, satu saran. Tidak memuji berlebihan. Jika AI gagal/parse error → self-check pakai rubrik.
- **Pengingat OpenClaw:** jam fleksibel, diatur sendiri di cron OpenClaw (tidak ada jam default di app). Format pesan ringkas 6–8 baris: judul goal, konsep hari ini, alasan 1 kalimat, kriteria mastery, jumlah review due (hilangkan barisnya jika 0), link PWA. Satu pengingat per hari, tanpa follow-up/spam.
- **Chat in-app:** satu timeline gabungan pesan app + Telegram (badge kecil "Telegram"); konteks AI = ringkasan bergulir + 10 pesan terakhir.
- **Export data:** `GET /api/export` → unduh JSON semua tabel tanpa secret (API key terenkripsi, `APP_SECRET`, `INTEGRATION_TOKEN` dikecualikan); tanpa import di v0.1.

### Sudah dikunci (Ronde 2 — lingkungan)

- **AI key:** API key OpenCode Go sudah tersedia dan siap dites di tahap 1. Belum ada key lain.
- **Tes key asli OpenCode Go (Task 10): BERHASIL** dengan model **`deepseek-v4.1-flash`** (23 Des 2026; 38 token input / 14 token output, usage aktual dari provider, `estimated=false`). Model default yang dipakai: `deepseek-v4.1-flash` (bukan kimi).
  - Dari `GET https://opencode.ai/inference/go/v1/models` (23 Des 2026): harga list input $0.15 / output $0.60 per 1J token (cache read $0.003), context 1.000.000, output maks 384.000, **tools + structured output + reasoning didukung**, ZDR 0 hari, allowance Go $100/bulan ekuivalen untuk model ini. Peak multiplier ×2 (Sen–Jum UTC 01–04 & 06–10 = WIB 08–11 & 13–17) belum dihitung di estimasi biaya lokal.
  - E2E roadmap nyata (23 Des 2026): goal "Bisa menulis fungsi generik TypeScript untuk proyek nyata" → 6 konsep, 7 relasi prasyarat, selesai ±15 dtk, 643 token input / 1606 token output, tanpa sumber eksternal karena Tavily belum dikonfigurasi. Data contoh ini tersimpan di D1 lokal untuk pengujian sesi harian.
  - E2E sesi harian nyata (23 Des 2026): konsep pertama "Fondasi TypeScript: …" dipelajari → teach-back dinilai AI skor **2/4 (belum lulus)** dalam ±9 dtk, feedback spesifik + jawaban acuan; sesi selesai, konsep tetap `learning`, belum ada review item (review pertama baru dijadwalkan saat teach-back lulus), usage `feedback` 715 in / 478 out. Ini membuktikan persona tutor teliti bekerja (bukan sekadar memuji).
  - E2E chat + tool nyata (23 Des 2026): chat streaming "any vs unknown" dijawab DeepSeek ±13 dtk; tool `propose_roadmap_update` dipanggil model → proposal pending → Terapkan → roadmap naik ke **v2** dan judul konsep pertama berubah menjadi "Dasar TypeScript: tipe, array, dan variabel". Tool calling streaming untuk OpenAI-compatible & Anthropic tercakup tes (`tests/adapters-tools.test.ts`).
  - Task 21–23 (23 Des 2026): export JSON tanpa secret (`tests/export.test.ts`), header keamanan/CSP di semua route API + `public/_headers` untuk aset statis, rate limit chat 30/menit, service worker (`public/sw.js`) hanya cache aset statis + shell; diuji di preview production (`/api/*` tidak pernah masuk Cache Storage, console bersih, fokus keyboard terlihat, overflow 390px = 0 di 5 layar). `bun run setup` lokal idempoten (`.dev.vars` tidak ditimpa). Catatan: audit axe otomatis belum dijalankan.
  - Task 24 (23 Des 2026): repo GitHub public `kyojinnime/shinpoku` dibuat + push, CI GitHub hijau (lint, typecheck, test, build); scan repo bersih dari secret. D1 production `shinpoku` dibuat dan migrasi diterapkan. Cloudflare Zero Trust/Access diaktifkan (org `silent-rain-6545.cloudflareaccess.com`): aplikasi self-hosted `Shinpoku` untuk `shinpoku.zeniku-kyojinnime.workers.dev` dengan 2 policy — allow email `kyojinnime@gmail.com` dan non_identity service token `OpenClaw` — plus IdP One-time PIN dan `auto_redirect_to_identity` sehingga halaman login langsung meminta email OTP. Worker production aktif dengan `APP_URL` production, CSP/header keamanan, `APP_SECRET` + `INTEGRATION_TOKEN` production (file lokal `.dev.vars.production`, di-ignore). Verifikasi: tanpa login root/API → 302 ke halaman login OTP; dengan service token root+aset 200 dan `/api/export` 200; `/api/integration/context` 401 tanpa Bearer / 200 dengan Bearer; script OpenClaw `context` ke URL production 200 (budget ok, goal null). Skill OpenClaw disalin ke `~/.openclaw/workspace/skills/shinpoku`; kredensial production untuk OpenClaw (`SHINPOKU_URL`, `INTEGRATION_TOKEN`, `CF-Access-Client-Id/Secret`) tersimpan di `.dev.vars.openclaw` lokal (di-ignore). **Sisa untuk pemilik**: login OTP di browser + isi provider AI/API key di Pengaturan production + buat goal (production DB masih kosong, jadi `/today` masih 404), daftarkan cron Telegram dengan `chat_id` pemilik, lalu uji `/today` dari OpenClaw. Audit axe otomatis tetap belum dijalankan.
- **Fallback AI:** otomatis dari key yang tersedia — coba OpenCode Go dulu; kalau gagal/limit, pakai provider pertama yang key-nya terisi (urut: OpenCode Console → OpenRouter → Anthropic API). Saat ini baru Go.
- **Tavily:** belum ada key; app dibangun tanpa riset dulu (degrade gracefully, key bisa diisi nanti di Settings).
- **OpenClaw:** terpasang via npm, versi `2026.12.16`; update tersedia `2026.12.18` (stable). Node lokal `24.22.2` di bawah patch keamanan Des 2026 — disarankan upgrade ke Node `24.24.0+` atau `26.15.1+` saat setup. Status provider `opencode-go` di OpenClaw belum dikonfirmasi; cek saat setup.
- **Cloudflare:** akun sudah ada, siap login (`npx cf auth login` dipandu saat setup; login `cf` terpisah dari Wrangler).
- **GitHub:** `gh` sudah login sebagai `kyojinnime` (akun pribadi).
- **Tooling lokal:** `bun 1.4.5`, `node 24.22.2`, `git 2.49.0`.

### Sudah dikunci (Ronde 3 — arah visual)

- **Dua mode:** terang dan gelap, struktur/dashboard sama (top bar, grid 2 kolom, label mono uppercase). Default mengikuti `prefers-color-scheme`; toggle manual tersimpan di `localStorage`.
- **Tema terang (palet Fokus):** bg `#F5F6FA`, surface `#FFFFFF`, ink `#131622`, muted `#5E6476`, line `#E3E7F1`, accent `#4252D6` (hover `#3645C2`), accent-soft `#ECEFFF`, ok `#177A52`, warn `#9A6200`.
- **Tema gelap (palet Malam):** bg `#0A0D12`, surface `#11161F`, surface-2 `#161C28`, line `#222A38`, ink `#E7EDF6`, muted `#8B96AB`, accent `#4FE3C1` (teks di atas aksen `#062018`), accent-soft `rgba(79,227,193,.12)`, warn `#FFB454`.
- **Tipografi:** Satoshi (UI/teks) + JetBrains Mono (label, angka, meta) di kedua mode; self-hosted via Fontsource. Ikon PWA: kanji 進歩.
- **Efek:** animasi masuk halus (fade + rise 6–10px, 240ms, ease-out), hormati `prefers-reduced-motion`.
- **Keputusan langkah berikutnya:** saya yang menentukan — susun rencana implementasi di `tasks/plan.md` + `tasks/todo.md` sebelum mengoding; langkah yang mengubah akun (buat repo GitHub public, deploy, setup Access) tetap minta konfirmasi.
- **Tooling Cloudflare (revisi):** memakai `cf` CLI 1.0 + `cloudflare.config.ts` (bukan Wrangler), karena `@cloudflare/vite-plugin` 2.x tidak lagi membaca `wrangler.jsonc`. `cf` butuh Node.js (bukan runtime Bun); semua script tetap dipanggil dengan `bun run ...`.
- **Font:** Satoshi di-self-host dari Fontshare (`public/fonts/*.woff2`, tidak ada paket Fontsource untuk Satoshi); JetBrains Mono dari `@fontsource/jetbrains-mono`.

### Sudah dikunci (Ronde 4 — upgrade learning engine, 23 Des 2026)

- **Prinsip:** belajar dulu, baru diuji. Tidak ada pertanyaan tentang Concept sebelum penjelasan + contoh benar ditampilkan (kecuali tebak cepat tanpa nilai).
- **Mastery dua gerbang:** `mastered` hanya jika teach-back lulus (skor ≥3/4) **dan** Application Task lulus (skor ≥3/4). Setelah itu review pertama H+1; ketahanan diuji lewat review berkala.
- **Kurikulum:** tetap jalur Concept berprasyarat tanpa modul; satu Concept = satu sesi ±20 menit; tambah `objective` terukur per Concept.
- **Mini-lesson AI lazy per Concept:** disimpan dan dipakai ulang (`concept_lessons`); berisi objective, explanation, worked_example (kode + output/trace untuk coding), common_mistakes, warmup_prediction opsional, quick_check 1–2 + jawaban + penjelasan, teach_back_prompt + rubrik, application_task (prompt, rubrik, jawaban acuan), review_application_prompt, sources hanya dari `concept_sources` hasil riset/Tavily. Validasi zod + retry sekali; gagal → fallback jujur dari info Concept, disimpan bertanda dan dicoba upgrade pada sesi berikutnya. Proposal yang mengubah isi Concept menghapus cache lesson dan bukti teach-back; reorder tidak.
- **Alur sesi:** review due campuran `recall`/`application` (interleaved maks 10) → mini-lesson → quick check (umpan balik + penjelasan, boleh ulang, tanpa skor) → teach-back (gagal: koreksi + re-teach singkat dari output grader + 1 retry sudut berbeda; gagal 2×: `learning`, sesi selesai, besok lesson varian sudut baru) → Application Task (gagal: koreksi + 1 retry; gagal 2×: `learning`; jika teach-back sudah lulus, besok ringkasan + tugas aplikasi baru berulang tanpa mengulang seluruh lesson).
- **Review:** interval 1-3-7-14-30-60; satu Review Item per Concept; jenis bergiliran `recall` (1/7/30) dan `application` (3/14/60); prompt dari lesson (fallback item lama); lulus naik tingkat, gagal reset 1 hari + kembali `recall`.
- **Feedback:** skor 1–4 + `what_right`, `what_wrong`, `explanation`, `reference_answer`, `next_step`; UI menampilkan koreksi mengajar lengkap. Self-check tetap ada dan dapat memenuhi gerbang saat AI gagal, tetapi kedua gerbang tetap wajib. Quick check/warmup tidak memakai self-check.
- **Tutor chat:** tombol “Tanya tutor” membawa snapshot sementara di `sessionStorage` (Concept, ringkasan lesson, soal, jawaban, feedback) sebagai `context` opsional ke chat; tidak disimpan di riwayat/DB dan tidak mengubah syarat mastery.
- **Migrasi aditif:** `0002_learning_engine.sql`; purpose usage `lesson`; `review_items.kind`; `session_answers.feedback_detail`; data lama aman. E2E lokal AI nyata lulus sampai `mastered` + review H+1. Production sudah dimigrasi dan di-deploy (Worker version `0e26e3a9-29a0-4c58-8546-9f60fcf01a81`) serta smoke test lolos (Access, export, integrasi OpenClaw).

### Sudah dikunci (Ronde 5 — sumber referensi, 24 Des 2026)

- **Riset per Concept (lazy, sekali):** saat mini-lesson pertama sebuah Concept dibuat, backend menjalankan riset Tavily satu kali (`concepts.researched_at`): 1 query artikel dari judul + objective (maks 3 halaman diambil) + 1 query video `"<judul> youtube tutorial"`. Hasil digabung ke `sources`/`concept_sources` tanpa duplikat URL (sumber lama dipertahankan); gagal/kosong tetap ditandai sudah diriset dan tidak diulang otomatis. Tanpa Tavily → tidak ada sumber, lesson tetap dibuat.
- **Jenis sumber:** `sources.kind` = `article` | `video`. Video hanya URL YouTube kanonik (watch/youtu.be/shorts/embed/live) yang diverifikasi via YouTube oEmbed (judul + channel); kandidat yang gagal verifikasi dilewati tanpa menggagalkan riset artikel. Sumber video adalah referensi tontonan — prompt melarang mengutip isi/transkrip video ke explanation, contoh, atau quote lesson. Lesson maks 5 sumber unik, video diutamakan bila ada.
- **Validasi sumber:** AI hanya boleh mengutip URL dari sumber Concept (maks 5, quote ≤600); di luar itu output invalid → retry/fallback. Feedback penilaian (teach-back/aplikasi) membawa sumber Concept yang sama.
- **Sumber chat:** tool `search_web` mengumpulkan sumber nyata (unik, maks 5 per pesan) ke state tool; sumber disimpan di `chat_messages.sources` (JSON) bersama jawaban, bukan diekstrak dari teks AI, dan dikembalikan saat riwayat dimuat; pesan Telegram lama default `[]`.
- **UI:** komponen `SourceList` (badge Artikel/Video, domain/publisher, kutipan singkat, empty state "Sumber tidak tersedia") dipakai di mini-lesson, feedback, chat (selalu tampil untuk balasan asisten), dan Roadmap.
- **Migrasi aditif:** `0003_reference_sources.sql` (`concepts.researched_at`, `sources.kind` default `article`, `chat_messages.sources` default `[]`); data lama aman. Tes: `tests/research.test.ts`, `tests/lesson.test.ts`, `tests/chat.test.ts`, `tests/db.test.ts` (total 20 file / 143 tes). E2E lokal AI + Tavily nyata lulus (goal lokal: lesson dengan 1 video YouTube + 3 artikel, feedback bersumber, mastered; onboarding Python dasar: 6 konsep + 12 sumber artikel; chat `search_web`: 5 sumber tersimpan). Production sudah dimigrasi (`0003_reference_sources.sql`) dan Worker versi `2f01995b-80a2-4f96-9fb8-fa0c1485ad86` aktif; smoke test production lolos (Access 302/200, export 200 + `concept_lessons` tanpa secret, integrasi `context` 401/200, `today` 200, `research` 200 `available:true`).

### Perbaikan pasca-Ronde 5 (25 Des 2026)

- **Proposal roadmap wajib UUID konsep:** AI chat dan OpenClaw sebelumnya hanya melihat nomor posisi konsep sehingga `propose_roadmap_update` bisa mengirim `after_concept_id: "6"` dan gagal saat approve (`concept_not_found`). Perbaikan: daftar konsep di prompt chat memuat `(id: <uuid>)` + aturan wajib UUID; `GET /api/integration/context` menambah `concepts[]` (id, position, status, title); `createProposal` memvalidasi patch dengan planner yang sama dengan apply sehingga ID angka ditolak saat dibuat (tool chat mengembalikan error ke AI; integration 400); proposal pending lama berangka tetap ditolak dan harus ditolak lalu diusulkan ulang. Smoke chat nyata lokal: AI memakai UUID posisi 6, proposal diterapkan → roadmap v2 dengan konsep posisi 7 `Modul dan Import di Python` dan prasyarat Function. Tidak ada migrasi schema. Production Worker versi `4e19f1fb-97a2-46a7-a9e6-2815bce49e4d` aktif; smoke test production lolos (`context` 200 dengan 6 konsep ber-UUID, propose `after_concept_id: "1"` ditolak 400 tanpa menambah proposal pending). Sisa milik pemilik: 1 proposal pending lama di production masih memakai `after_concept_id: "6"` — tolak lalu minta AI/OpenClaw mengusulkan ulang agar memakai UUID.
- **Backlog keamanan:** audit focused source-only (25 Des 2026, commit `8427fc3`) mencatat 10 temuan berbasis source (terutama API Worker tanpa auth sendiri selain Cloudflare Access dan service token OpenClaw berlaku seluruh aplikasi) di `docs/security-backlog.md`; status **belum diperbaiki**, sebagian butuh validasi deployment/egress/model. Tidak ada secret di riwayat git.

### Belum dikunci

- **Adapter Telegram bawaan app** untuk pengguna tanpa OpenClaw (di luar v0.1; ditinjau ulang setelah rilis).

---

## 4. Risiko yang diketahui

- **OpenCode Go API untuk app non-coding-agent belum terbukti.** Perlu tes dengan key asli; fallback pay-as-you-go sudah disiapkan.
- **Skill/cron OpenClaw** bisa berbeda antar versi; perlu dites dengan OpenClaw user.
- **Cloudflare Zero Trust** kadang meminta kartu saat aktivasi; free plan tidak menagih.
- **Kualitas riset AI** bisa keliru; mitigasi dengan sitasi, sumber resmi, dan undo.
- **Batas free tier Cloudflare dihitung per akun**; untuk pemakaian personal masih longgar.
- **Service token Access adalah kredensial statis**; simpan sebagai secret, rotasi, dan tetap verifikasi token integrasi di Worker.

---

## 5. Referensi utama

- Cloudflare Workers limits & pricing: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare static assets billing: https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
- Cloudflare D1 pricing: https://developers.cloudflare.com/d1/platform/pricing/
- Cloudflare Access untuk Workers: https://developers.cloudflare.com/workers/configuration/cloudflare-access/
- Cloudflare Access service tokens: https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/
- OpenCode Go: https://opencode.ai/docs/console/go
- OpenCode Inference API: https://opencode.ai/docs/console/api/inference
- Claude Code auth/third-party: https://code.claude.com/docs/en/agent-sdk/quickstart
- Claude pricing: https://platform.claude.com/docs/en/about-claude/pricing
- OpenClaw providers (OpenCode Go): https://docs.openclaw.ai/providers/opencode-go
- OpenClaw cron: https://docs.openclaw.ai/cli/cron
- OpenClaw MCP: https://docs.openclaw.ai/tools/mcp
- Tavily credits: https://docs.tavily.com/documentation/api-credits
- Meta-analisis retrieval/spacing/interleaving 2026: https://link.springer.com/article/10.1007/s10648-026-10225-5
- Spaced retrieval meta-analysis: https://link.springer.com/article/10.1007/s10648-020-09572-8
- AI tutor RCT Harvard 2025: https://www.nature.com/articles/s41598-025-97652-6
- Khanmigo 2-year study: https://doi.org/10.26300/kner-hv33
