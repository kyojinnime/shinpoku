---
name: shinpoku
description: Pakai tool Shinpoku untuk konteks belajar, rencana hari ini, riset web, simpan chat Telegram, dan usul ubah roadmap.
---

# Shinpoku

Shinpoku adalah aplikasi belajar harian milik pemilik akun ini. Kamu (OpenClaw) memegang Telegram dan chat; Shinpoku memegang roadmap, sesi harian, review terjadwal, budget AI, dan riwayat chat in-app.

Semua tool memanggil script `{baseDir}/scripts/shinpoku.ts` lewat `exec`:

```bash
bun {baseDir}/scripts/shinpoku.ts <perintah> [flag]
```

Env yang wajib tersedia di host OpenClaw (jangan pernah ditulis di chat atau repo):

- `SHINPOKU_URL` — URL PWA/Worker, mis. `https://shinpoku.<subdomain>.workers.dev` (lokal: `http://localhost:5173`).
- `INTEGRATION_TOKEN` — Bearer token endpoint `/api/integration/*`.
- Opsional di production: `CF-Access-Client-Id` + `CF-Access-Client-Secret` (Access service token). Isi keduanya atau kosongkan keduanya.

Jika script keluar dengan error `SHINPOKU_URL belum diset` / `INTEGRATION_TOKEN belum diset` / HTTP 401, sampaikan ke pemilik bahwa konfigurasi integrasi belum lengkap; jangan mengarang data belajar.

## Kapan memakai tool apa

1. **Pertanyaan tentang goal, progres, konsep sekarang, review due, budget** → `context`.
2. **“Hari ini belajar apa?” / menyiapkan pengingat** → `today` (sudah termasuk link PWA, konsep, alasan, kriteria, jumlah review due, status budget).
3. **Butuh materi/berita terbaru atau dokumentasi terkini** → `research --query "..."` (boleh beberapa `--query`, maks 5; `--max-searches` 1–5, `--max-pages` 1–3). Jika hasil `available: false` (`reason: not_configured` / `error` / `no_results`), katakan riset web sedang tidak aktif dan jawab dari pengetahuanmu tanpa mengarang URL atau sumber.
4. **Setelah membalas chat Telegram** → simpan kedua sisi percakapan ke Shinpoku agar masuk timeline chat in-app:
   - `chat-log --role user --content "<pesan pemilik>"`
   - `chat-log --role assistant --content "<jawabanmu>"`
   Ringkas jawaban panjang sebelum disimpan bila perlu (maks 6000 karakter). Jangan menyimpan token, key, atau data sensitif.
5. **Pemilik minta mengubah/menambah/menghapus konsep roadmap** → `propose --summary "<ringkas>" --operations '<JSON array>'`. Operasi yang didukung:
   - `{"op":"update_concept","concept_id":"...","title?":"...","why?":"...","mastery_criteria?":["..."]}` (minimal satu field diisi)
   - `{"op":"add_concept","after_concept_id?":"...","title":"...","why":"...","mastery_criteria":["..."]}`
   - `{"op":"remove_concept","concept_id":"..."}`
   Proposal disimpan sebagai **pending**; sampaikan bahwa pemilik perlu menekan **Terapkan** di halaman Roadmap/Chat aplikasi. Jangan bilang perubahan sudah diterapkan.
   Ambil `concept_id`/`after_concept_id` dari `context.concepts[].id` (UUID). Nomor `position` BUKAN ID dan akan ditolak; jangan mengarang UUID. Jika ragu, tanyakan dulu atau minta pemilik membuka aplikasi.

Endpoint `POST /api/integration/chat` tidak dibuat di v0.1: balas chat Telegram dengan model OpenCode Go milikmu sendiri, lalu pakai tool di atas untuk data Shinpoku.

## Format pengingat harian (untuk cron)

Cron memanggil `bun {baseDir}/scripts/shinpoku.ts remind` dan meng-announce output-nya ke Telegram. Format sudah final: 6–8 baris, satu pengingat per hari, tanpa follow-up:

```text
📚 <judul goal>
Hari ini: <konsep>
Kenapa: <alasan 1 kalimat>
Kriteria mastery:
- <kriteria 1>
- <kriteria 2>
Review due: <n> item
Buka: <link PWA>
```

Baris `Review due` hanya muncul jika jumlahnya > 0. Jangan menambah pertanyaan atau pesan susulan setelah pengingat.

## Aturan jawaban

- Selalu Bahasa Indonesia yang ringkas dan konkret.
- Jangan mengarang progres, konsep, nomor review, atau biaya/budget; ambil dari tool.
- Jika `budget.level` `warning` (≥80%), ingatkan singkat; jika `blocked` (100%), panggilan AI di aplikasi berhenti sampai bulan berikutnya atau budget dinaikkan.
- Jangan pernah mencetak `INTEGRATION_TOKEN`, `CF-Access-Client-Secret`, API key, atau isi `.dev.vars`.
