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

**Roadmap Aktif**:
**Roadmap** yang masih berjalan; maksimal tiga sekaligus, masing-masing punya satu **Session** per hari. Satu **Goal** aktif hanya punya satu **Roadmap** aktif.
_Avoid_: goal aktif, roadmap berjalan

**Roadmap Terpilih**:
Satu **Roadmap Aktif** yang menjadi konteks **Chat** dan target default **Roadmap Proposal**. **Roadmap** baru otomatis terpilih; jika **Roadmap Terpilih** selesai atau diarsipkan, pilihan pindah ke **Roadmap Aktif** terbaru yang tersisa atau kosong bila tidak ada.
_Avoid_: roadmap utama, roadmap default, current roadmap

**Roadmap Selesai**:
**Roadmap** yang keluar dari **Today**: selesai otomatis saat semua **Concept**-nya `mastered`, atau diarsipkan manual oleh **Owner**. **Review** terjadwalnya berhenti ditagih, tetapi datanya tetap tersimpan dan ikut export.
_Avoid_: roadmap arsip, goal selesai, roadmap lama

**Concept**:
Satu unit pemahaman dalam **Roadmap** dengan tujuan terukur (**Objective**), alasan pentingnya, kriteria **Mastery**, dan **Source**.
_Avoid_: materi, topik, lesson, bab

**Objective**:
Tujuan belajar terukur milik sebuah **Concept**: apa yang bisa dijelaskan atau dilakukan **Owner** setelah menguasainya.
_Avoid_: target, output, hasil akhir

**Prerequisite**:
Relasi antar-**Concept** di mana satu konsep harus dikuasai sebelum konsep lain tersedia.
_Avoid_: dependency, syarat

**Mastery**:
Bukti pemahaman sebuah **Concept** yang mensyaratkan **Teach-back** lulus **dan** **Application Task** lulus (masing-masing skor ≥3/4). Status konsep: `locked`, `available`, `learning`, `mastered`.
_Avoid_: selesai, progress, completion

**Mini-lesson**:
Materi belajar per **Concept** yang memuat **Objective**, penjelasan, contoh benar langkah demi langkah, miskonsepsi umum, **Quick Check**, prompt **Teach-back**, **Application Task**, prompt review aplikasi, dan sumber. Dibuat sekali lalu dipakai ulang.
_Avoid_: modul, bab, slide

**Quick Check**:
Pertanyaan cek pemahaman singkat setelah **Mini-lesson** dengan umpan balik dan penjelasan langsung. Tanpa skor dan tidak dihitung untuk **Mastery**.
_Avoid_: kuis, ujian, tes

**Application Task**:
Tugas menerapkan **Concept** pada situasi baru, dinilai AI dengan rubrik dan jawaban acuan. Salah satu dari dua syarat **Mastery**.
_Avoid_: proyek, PR, tugas akhir

**Source**:
Rujukan tervalidasi (URL, judul, domain/publisher, waktu diambil, kutipan singkat, jenis `article`/`video`) yang mendasari sebuah **Concept**, jawaban chat, atau umpan balik penilaian. Hanya berasal dari hasil riset/tool nyata; jika tidak ada, UI menampilkan "Sumber tidak tersedia".
_Avoid_: referensi, link, sitasi

**Roadmap Proposal**:
Usulan perubahan **Roadmap** dari chat atau **OpenClaw** yang menunggu approve atau undo dari **Owner**.
_Avoid_: saran, draft, usulan roadmap

## Latihan harian

**Session**:
Sesi belajar harian untuk satu **Roadmap Aktif**: review due, **Mini-lesson** satu **Concept**, **Quick Check**, **Teach-back**, **Application Task**, umpan balik AI, lalu selesaikan atau jadwalkan review berikutnya. Dibuat lazy saat **Owner** membuka app.
_Avoid_: lesson, pertemuan, kelas

**Review**:
Menjawab **Review Item** yang jatuh tempo tanpa melihat materi; item dicampur antar-**Concept**. Jenisnya bergiliran: `recall` pada interval 1/7/30 hari dan `application` pada interval 3/14/60 hari.
_Avoid_: kuis, quiz, latihan soal

**Review Item**:
Prompt beserta rubrik atau jawaban acuan untuk satu **Concept** (satu item per Concept), dengan jadwal `due`, interval (1, 3, 7, 14, 30, 60 hari), jenis `recall`/`application`, `reps`, `lapses`, dan hasil terakhir. Gagal mereset interval ke 1 hari; lulus naik satu tingkat.
_Avoid_: kartu, flashcard, card, tugas

**Teach-back**:
Menjelaskan sebuah **Concept** dengan kata sendiri sebagai salah satu bukti **Mastery**. Boleh retry sekali di sesi yang sama; gagal dua kali membuat **Concept** tetap `learning` dan besok memakai sudut penjelasan berbeda.
_Avoid_: ringkasan, resume, menjelaskan ulang

**Session Answer**:
Jawaban **Owner** atas **Review**, **Teach-back**, atau **Application Task** dalam sebuah **Session**, beserta skor 1–4, umpan balik AI terstruktur (`what_right`, `what_wrong`, `explanation`, `reference_answer`, `next_step`), atau hasil self-check.
_Avoid_: jawaban, submission, attempt

## Komunikasi & operasi

**Chat Message**:
Pesan dalam percakapan bebas dengan channel `app` atau `telegram`, plus daftar **Source** dari tool web (`sources`) untuk jawaban asisten.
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
