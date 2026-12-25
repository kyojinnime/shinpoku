# Backlog Keamanan — Audit Focused Review (25 Des 2026)

Status: **belum diperbaiki** — dicatat dari audit source-only (Guidance mode `security-audit`) di commit `8427fc3`. Tidak ada eksekusi kode, build, test, browser, atau probing production saat audit. Semua butir di bawah berbasis source dan sebagian besar berstatus **butuh validasi** (konfigurasi Cloudflare Access, perilaku egress Workers, atau perilaku model) sebelum bisa disebut confirmed.

Hal yang sudah dicek dan tidak bermasalah: tidak ada secret asli di riwayat git (hanya fixture dummy di tests; `.dev.vars*` tidak ter-track), enkripsi AES-GCM 256 + HKDF dengan IV acak, masking key/export tanpa secret, perbandingan Bearer integrasi timing-safe, query SQL parameterized, tanpa sink XSS (`dangerouslySetInnerHTML`/`innerHTML`/`eval`), CSP ketat, service worker tidak meng-cache `/api/*`/`/cdn-cgi/*`, URL sumber http(s) tervalidasi + `noopener noreferrer`, schema Zod strict, dan ID self-check/review ter-scope ke sesi aktif.

## Prioritas tinggi (kondisional pada konfigurasi deployment)

### 1. API `/api/*` non-integrasi tidak punya autentikasi di Worker

- **Status:** butuh validasi deployment (dampak tinggi bila Access bisa dilewati).
- **Bukti:** `src/worker/index.ts:17-28` hanya memasang `securityHeaders`; `src/worker/middleware/security.ts:38-65` hanya cek Origin + header keamanan. `tasks/plan.md:14` menyebut middleware yang menolak request tanpa `Cf-Access-Authenticated-User-Email`, tetapi middleware itu tidak ada di kode. Route settings, providers, export, chat, proposals, today, goals tidak punya cek auth sendiri.
- **Dampak bila hostname/path lolos Access (mis. preview URL/alias Worker, path salah scope):** baca/export semua data, ubah approval/settings, dan exfiltrasi API key provider: `PUT /api/providers/:id` bisa mengganti `baseUrl` tanpa mengirim `apiKey` (key lama dipertahankan, `settings.ts:245-276`) lalu `POST /api/providers/:id/test` mendekripsi key dan mengirimkannya ke URL baru (`provider-test.ts:58-78`, header di adapter).
- **Butuh validasi:** apakah Cloudflare Access production menutup semua hostname/path Worker (termasuk preview URL) dan tidak ada bypass policy.
- **Perbaikan minimum:** middleware Worker fail-closed untuk `/api/*` non-integrasi di production (verifikasi JWT Access atau header identitas owner), dan pastikan preview URL nonaktif/tercover.

### 2. Service token Access OpenClaw berlaku untuk seluruh aplikasi

- **Status:** butuh validasi policy Access (dampak sedang–tinggi bila token bocor).
- **Bukti:** `README.md:90-91`, `docs/openclaw.md` memakai satu aplikasi Access untuk Worker dengan policy pemilik + service token OpenClaw; `tasks/todo.md` mencatat service token OpenClaw berhasil mengakses `/api/export` (200). Worker tidak membedakan principal service token dari sesi browser.
- **Dampak:** siapa pun yang memegang service token statis OpenClaw (tersimpan di host OpenClaw dan `.dev.vars.openclaw`) mendapat akses penuh ke API aplikasi, bukan hanya `/api/integration/*`, termasuk rantai pencurian API key provider di temuan 1.
- **Butuh validasi:** scope aplikasi/policy Access saat ini; apakah service token bisa dibatasi ke path `/api/integration/*`.
- **Perbaikan minimum:** pisahkan aplikasi/policy Access untuk `/api/integration/*` (hanya service token + Bearer) vs aplikasi utama (hanya email OTP pemilik); rotasi service token OpenClaw setelah perubahan.

## Prioritas sedang

### 3. Prompt injection dari konten web → exfiltrasi konteks lewat `fetch_page`

- **Status:** butuh validasi perilaku model + uji red-team.
- **Bukti:** konten tak tepercaya dari `search_web`/`fetch_page` masuk ke konteks model (`chat-tools.ts:144-201`); system prompt memuat roadmap, ringkasan chat, 10 pesan terakhir, dan konteks tutor/jawaban/feedback (`prompts.ts:399-432`, `chat.ts:246-260`). Model bisa diarahkan memanggil `fetch_page` ke URL penyerang berisi data konteks; UI hanya menampilkan status tanpa URL. Tidak ada API key di prompt.
- **Perbaikan minimum:** batasi `fetch_page` ke URL hasil `search_web` pada pesan/turn yang sama atau minta konfirmasi host baru; batasi konteks sensitif pada turn yang memakai tool.

### 4. Celah guard SSRF (`validatePublicUrl`)

- **Status:** butuh validasi egress Workers (dampak tergantung apakah Workers bisa menjangkau loopback/privat).
- **Bukti:** `src/worker/lib/url-guard.ts:90-143` hanya cek leksikal. Lolos: host trailing dot (`http://localhost./`, `http://foo.internal./`), IPv6 khusus (`[::7f00:1]` bentuk kanonik `[::127.0.0.1]`, `[64:ff9b::7f00:1]`, `[2002:7f00:1::]`, `[fec0::1]`), dan hostname yang resolve DNS ke IP privat (tanpa cek resolusi). Mencapai `fetchPublicPage` via `research.ts:205-235` dan `chat-tools.ts:184-196`.
- **Perbaikan minimum:** normalisasi trailing dot, parser IPv6 proper/allowlist global unicast, cek hasil DNS per hop (atau allowlist destination), tambah tes regresi.

### 5. GET dengan efek samping & biaya lolos cek CSRF Origin

- **Status:** butuh validasi atribut cookie `CF_Authorization` (SameSite) dan perilaku Access.
- **Bukti:** `security.ts:41-54` hanya menolak jika header `Origin` ada dan beda; navigasi GET top-level tidak mengirim Origin. `GET /api/today` membuat sesi & mengubah status konsep (`routes/today.ts:46-52`, `session.ts:221-300`); `GET /api/today/lesson` bisa memicu riset Tavily + panggilan AI (`routes/today.ts:54-60`, `session.ts:994-1026`).
- **Perbaikan minimum:** jadikan pembuatan sesi/lesson aksi POST eksplisit, atau tolak request lintas situs via `Sec-Fetch-Site`/Origin untuk GET yang menulis.

## Prioritas rendah (hardening / batas resource)

### 6. Tool call per langkah model tidak dibatasi total

- **Bukti:** `chat.ts:210-229` mengeksekusi semua `toolCalls` dari model; hanya `search_web` yang punya counter (`chat-tools.ts:134-143`); `fetch_page` dan `propose_roadmap_update` bebas dalam 3 langkah.
- **Perbaikan minimum:** counter total + per-tool di `ChatToolState` dan batasi jumlah `toolCalls` per langkah.

### 7. Budget guard check-then-act & stream terputus tidak tercatat

- **Bukti:** `ai.ts:154-176` cek budget sebelum panggilan; panggilan konkuren bisa sama-sama lolos. `streamAI` (`ai.ts:275-334`) hanya mencatat usage saat event `done`; stream error/abort setelah delta bisa memakai token tanpa tercatat.
- **Perbaikan minimum:** reservasi biaya atomik sebelum panggilan + rekonsiliasi; catat estimasi usage di jalur abort/finally.

### 8. Rate limiter in-memory per isolate

- **Bukti:** `routes/integration.ts:32-35,177-199` dan `routes/chat.ts:11-25` memakai `Map` lokal (`lib/rate-limit.ts:13-55`) yang reset per isolate; batas 60/menit integrasi dan 30/menit chat tidak global.
- **Perbaikan minimum:** pindah ke Durable Object/Rate Limiting binding/D1 dengan TTL dan batas jumlah key.

### 9. ReDoS regex ekstraksi HTML

- **Bukti:** `research.ts:30-31` `SCRIPT_STYLE_BLOCKS` memakai lazy `[\s\S]*?` + backreference; halaman 300 KB berisi banyak `<script` tanpa penutup berpotensi backtracking kuadratik di `extractTextFromHtml` (`research.ts:188-197`). Belum di-benchmark.
- **Perbaikan minimum:** scanner linear tanpa backreference atau `HTMLRewriter`; tes regresi tag tidak tertutup.

### 10. Kutipan sitasi roadmap tidak diverifikasi ke sumber

- **Bukti:** `roadmap.ts:205-226` memilih `source.quote` dari output AI meskipun tidak cocok dengan kutipan riset tersimpan; URL tetap tervalidasi tetapi kutipan bisa difabrikasi lewat prompt injection.
- **Perbaikan minimum:** selalu pakai kutipan server-side atau pastikan substring kutipan riset.

## Catatan lain (bukan temuan terpisah)

- `provider.baseUrl` menerima URL http(s) apa pun (termasuk `http://` dan host internal) karena hanya dikonfigurasi pemilik; ini memperbesar dampak temuan 1/2, pertimbangkan wajib HTTPS atau blokir host privat.
- Semua butir di atas belum diverifikasi dengan eksekusi lokal/production sesuai aturan audit; validasi penuh butuh sandbox OS (WSL/Docker belum terpasang di mesin ini).
