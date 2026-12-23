# Shinpoku

Aplikasi belajar harian personal: mengubah **Goal** menjadi **Roadmap**, menjalankan **Session** harian, menjadwalkan **Review Item**, dan terhubung ke **OpenClaw** untuk pengingat Telegram.

## Pengguna

**Owner**:
Satu-satunya pengguna sebuah instance Shinpoku; login lewat Cloudflare Access (email OTP). Tidak ada multi-user.
_Avoid_: user, akun, member

## Belajar

**Goal**:
Hasil belajar yang ingin dicapai **Owner** dalam satu topik, dengan alokasi menit per hari dan hari per minggu.
_Avoid_: target, objective

**Roadmap**:
Rencana belajar terurut untuk sebuah **Goal**, berisi **Concept** beserta relasi **Prerequisite**-nya.
_Avoid_: kurikulum, syllabus, path, silabus

**Concept**:
Satu unit pemahaman dalam **Roadmap** dengan alasan pentingnya, kriteria **Mastery**, dan **Source**.
_Avoid_: materi, topik, lesson, bab

**Prerequisite**:
Relasi antar-**Concept** di mana satu konsep harus dikuasai sebelum konsep lain tersedia.
_Avoid_: dependency, syarat

**Mastery**:
Bukti pemahaman sebuah **Concept** dari jawaban, **Teach-back**, atau tugas — bukan sekadar membaca. Status konsep: `locked`, `available`, `learning`, `mastered`.
_Avoid_: selesai, progress, completion

**Source**:
Rujukan (URL, judul, publisher, waktu diambil, kutipan) yang mendasari sebuah **Concept**.
_Avoid_: referensi, link, sitasi

**Roadmap Proposal**:
Usulan perubahan **Roadmap** dari chat atau **OpenClaw** yang menunggu approve atau undo dari **Owner**.
_Avoid_: saran, draft, usulan roadmap

## Latihan harian

**Session**:
Sesi belajar harian untuk satu **Goal**: **Recall** item jatuh tempo, satu **Concept** baru, tugas atau **Teach-back**, umpan balik AI, lalu jadwalkan review berikutnya. Dibuat lazy saat **Owner** membuka app.
_Avoid_: lesson, pertemuan, kelas

**Recall**:
Menjawab **Review Item** yang jatuh tempo tanpa melihat materi; item dicampur antar-**Concept**.
_Avoid_: kuis, quiz, latihan soal

**Review Item**:
Prompt beserta rubrik atau jawaban acuan untuk satu **Concept**, dengan jadwal `due`, interval (1, 3, 7, 14, 30, 60 hari), `reps`, `lapses`, dan hasil terakhir.
_Avoid_: kartu, flashcard, card, tugas

**Teach-back**:
Menjelaskan sebuah **Concept** dengan kata sendiri sebagai bukti **Mastery**.
_Avoid_: ringkasan, resume, menjelaskan ulang

**Session Answer**:
Jawaban **Owner** atas tugas atau **Teach-back** dalam sebuah **Session**, beserta skor 1–4 dan umpan balik AI.
_Avoid_: jawaban, submission, attempt

## Komunikasi & operasi

**Chat Message**:
Pesan dalam percakapan bebas dengan channel `app` atau `telegram`.
_Avoid_: pesan, message, history

**OpenClaw**:
Agen eksternal milik **Owner** yang memegang Telegram, cron pengingat, dan chat Telegram; memakai endpoint integrasi Shinpoku.
_Avoid_: bot, telegram bot

**Integration Token**:
Token Bearer yang wajib disertakan pada setiap panggilan endpoint `/api/integration/*`.
_Avoid_: API key, service token

**Usage Record**:
Catatan satu panggilan AI: tujuan panggilan, model, token input/output, dan estimasi biaya.
_Avoid_: log token, billing

**Budget Cap**:
Batas estimasi biaya AI per bulan milik **Owner**; peringatan di 80% dan panggilan AI diblokir di 100%.
_Avoid_: limit, quota, budget
