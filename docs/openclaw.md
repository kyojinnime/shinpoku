# Integrasi OpenClaw

OpenClaw memegang Telegram, cron pengingat, dan chat Telegram. Shinpoku menyediakan endpoint `/api/integration/*` (Bearer `INTEGRATION_TOKEN`, lewat Cloudflare Access service token di production) dan skill + script siap pakai di folder `openclaw/`. Shinpoku mendukung maksimal **3 roadmap aktif** sekaligus (masing-masing satu sesi per hari); OpenClaw melihat semuanya lewat `/context` dan `/today`.

## 1. Endpoint

Semua endpoint butuh header:

```http
Authorization: Bearer <INTEGRATION_TOKEN>
```

Di production tambahkan header Access service token:

```http
CF-Access-Client-Id: <client-id>
CF-Access-Client-Secret: <client-secret>
```

| Endpoint                           | Method | Fungsi                                                                                                               |
| ---------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------- |
| `/api/integration/context`         | GET    | Semua roadmap aktif (`roadmaps[]`, maks 3) + `selectedRoadmapId`; tiap item: goal, roadmap, `concepts[]` ber-UUID, `currentConcept`, `dueReviews`, `progress`, `lastCompletedSession`, `selected`. Field top-level lama tetap ada untuk roadmap terpilih; budget & link PWA ikut. |
| `/api/integration/today`           | GET    | Ringkasan sesi hari ini siap-announce untuk semua roadmap aktif (`roadmaps[]`): `roadmapId`, `goalTitle`, `concept`, `dueReviews`, `progress`, `sessionStatus`, `teachBackPrompt`, `link`, `selected`. Field top-level lama tetap untuk roadmap terpilih. 404 `roadmap_not_found` bila tidak ada roadmap aktif. |
| `/api/integration/research`        | POST   | `{ queries: string[], maxSearches?, maxPages? }` → hasil Tavily + sitasi; `available:false` tanpa Tavily.            |
| `/api/integration/chat-log`        | POST   | `{ role: "user" \| "assistant", content: string }` → simpan pesan channel `telegram`.                                |
| `/api/integration/roadmap/propose` | POST   | `{ roadmap_id?, summary, patch: { operations } }` → proposal pending pada roadmap target; pemilik approve/reject di aplikasi. |

Rate limit: 60 permintaan/menit per klien (HTTP 429 + `Retry-After`). `POST /api/integration/chat` sengaja tidak dibuat di v0.1 karena OpenClaw memakai model OpenCode Go-nya sendiri.

Catatan multi-roadmap:

- `context.roadmaps[]` hanya berisi roadmap aktif (maks 3). Roadmap yang selesai otomatis (semua Concept `mastered`) atau diarsipkan manual keluar dari daftar ini dan review-nya berhenti ditagih, tetapi datanya tetap tersimpan dan ikut export JSON.
- `selectedRoadmapId` adalah roadmap terpilih untuk Chat in-app; `roadmaps[].selected` menandai item itu. Roadmap baru otomatis terpilih; jika terpilih selesai/diarsipkan, pilihan pindah ke roadmap aktif terbaru yang tersisa.
- `POST /api/integration/roadmap/propose`: `roadmap_id` opsional berupa **UUID roadmap** dari `context.roadmaps[].roadmap.id`. Jika diisi, harus roadmap aktif (selain itu 404 `roadmap_not_found`); jika kosong, dipakai roadmap terpilih. `concept_id`/`after_concept_id` wajib memakai **UUID** dari `concepts[]` milik roadmap target — bukan nomor `position`. Proposal divalidasi saat dibuat dan ditolak `400 concept_not_found` bila ID tidak ada; proposal untuk roadmap selesai/arsip ditolak.

## 2. Variabel lingkungan host OpenClaw

Simpan di konfigurasi host/shell OpenClaw (jangan commit):

```bash
export SHINPOKU_URL="https://shinpoku.<subdomain>.workers.dev"   # lokal: http://localhost:5173
export INTEGRATION_TOKEN="<token yang sama dengan secret Worker>"
export CF_ACCESS_CLIENT_ID="<client-id service token Access>"        # production
export CF_ACCESS_CLIENT_SECRET="<client-secret service token Access>" # production
```

Jika salah satu dari dua variabel Access diisi, keduanya wajib diisi. Untuk lokal cukup `SHINPOKU_URL` dan `INTEGRATION_TOKEN`.

## 3. Pasang skill & script

Salin folder `openclaw/skills/shinpoku` ke workspace skill OpenClaw:

```bash
mkdir -p ~/.openclaw/workspace/skills
cp -r openclaw/skills/shinpoku ~/.openclaw/workspace/skills/shinpoku
```

Skill memakai frontmatter AgentSkills (`name`, `description`) dan menjalankan script lewat `exec`:

```bash
bun ~/.openclaw/workspace/skills/shinpoku/scripts/shinpoku.ts context
bun ~/.openclaw/workspace/skills/shinpoku/scripts/shinpoku.ts today
bun ~/.openclaw/workspace/skills/shinpoku/scripts/shinpoku.ts remind
bun ~/.openclaw/workspace/skills/shinpoku/scripts/shinpoku.ts research --query "typescript 5 generics"
bun ~/.openclaw/workspace/skills/shinpoku/scripts/shinpoku.ts chat-log --role user --content "Halo"
bun ~/.openclaw/workspace/skills/shinpoku/scripts/shinpoku.ts propose \
  --roadmap-id "<uuid roadmap dari context.roadmaps[].roadmap.id>" \
  --summary "Perjelas judul konsep pertama" \
  --operations '[{"op":"update_concept","concept_id":"<uuid konsep>","title":"Judul baru"}]'
```

Catatan:

- Tanpa env → pesan error jelas (`SHINPOKU_URL belum diset` / `INTEGRATION_TOKEN belum diset`).
- HTTP 401 → cek token/Access service token; HTTP 429 → tunggu sebentar.
- `--roadmap-id` opsional di `propose`; jika tidak diisi, proposal menarget roadmap terpilih.
- `remind` mencetak satu blok per roadmap aktif (maks 3 blok, dipisah baris kosong; tiap blok 6–8 baris; baris `Review due` hilang jika 0). Jika tidak ada roadmap aktif, mencetak `Belum ada roadmap aktif.`.

## 4. Cron pengingat

Lihat `openclaw/cron/reminders.example.yaml`. Contoh pendaftaran (jam & timezone fleksibel, satu pengingat per hari, tanpa follow-up):

```bash
openclaw automations add \
  --name "shinpoku-reminder" \
  --cron "0 7 * * *" \
  --tz "Asia/Jakarta" \
  --command "bun ~/.openclaw/workspace/skills/shinpoku/scripts/shinpoku.ts remind" \
  --command-cwd "$HOME" \
  --announce \
  --channel telegram \
  --to "<chat_id_telegram_kamu>"
```

Perintah di atas mengikuti dokumentasi OpenClaw terbaru (`automations` adalah nama baru, `cron` tetap alias; flag `--command`, `--announce`, `--channel`, `--to`). Versi OpenClaw di mesinmu (`openclaw --version`) bisa berbeda — cocokkan `openclaw automations add --help` sebelum mendaftarkan.

## 5. Uji cepat lokal

1. Jalankan Worker lokal dengan secret dev: `bun run dev` (pastikan `INTEGRATION_TOKEN` di `.dev.vars`).
2. Tanpa token → harus gagal jelas:

```bash
SHINPOKU_URL=http://localhost:5173 bun openclaw/skills/shinpoku/scripts/shinpoku.ts today
```

3. Dengan token:

```bash
SHINPOKU_URL=http://localhost:5173 INTEGRATION_TOKEN="<nilai .dev.vars>" \
  bun openclaw/skills/shinpoku/scripts/shinpoku.ts context
SHINPOKU_URL=http://localhost:5173 INTEGRATION_TOKEN="<nilai .dev.vars>" \
  bun openclaw/skills/shinpoku/scripts/shinpoku.ts remind
```

4. Uji `propose` ke roadmap tertentu memakai `--roadmap-id` dari `context.roadmaps[].roadmap.id`.

## 6. Yang perlu dites di perangkat pemilik

- Versi/skema cron OpenClaw terpasang (nama perintah, flag, dan apakah `--command` meneruskan env host).
- Provider `opencode-go` di OpenClaw (chat Telegram memakai model OpenCode Go milik OpenClaw sendiri).
- Service token Access di production: pastikan kebijakan Access mengizinkan service token menuju `/api/integration/*`.
- Salinan skill di `~/.openclaw/workspace/skills/shinpoku/SKILL.md` sudah disinkronkan dengan versi repo.
