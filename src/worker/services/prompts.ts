import type { ResearchResult } from "../../shared/research";
import type { GoalInput, GoalLevel, RoadmapDto } from "../../shared/roadmap";
import type { ChatMessage } from "../adapters/types";

const LEVEL_LABELS: Record<GoalLevel, string> = {
  pemula: "pemula (belum punya dasar)",
  pernah_belajar: "pernah belajar sedikit tapi perlu menyegarkan",
  paham_dasar: "paham dasar dan siap ke konsep lanjutan",
};

const ROADMAP_SYSTEM_PROMPT = `Kamu adalah perancang kurikulum dan tutor teknis yang teliti untuk Shinpoku, aplikasi belajar harian pribadi.
Tugasmu: mengubah satu goal belajar (fokus awal: topik coding/tech) menjadi roadmap yang runtut dan realistis.

Kembalikan HANYA satu objek JSON valid tanpa teks lain, tanpa pagar markdown. Struktur wajib:
{
  "goal_title": string,
  "summary": string,
  "concepts": [
    {
      "title": string,
      "why": string,
      "mastery_criteria": [string, ...],
      "prerequisites": [number, ...],
      "sources": [{ "url": string, "quote": string }, ...]
    }
  ]
}

Aturan wajib:
- Bahasa Indonesia; istilah teknis Inggris yang lazim boleh dipertahankan.
- concepts berisi 4 sampai 8 konsep, urut dari paling dasar ke paling lanjut; sesuaikan jumlah dengan waktu belajar (jangan terlalu banyak untuk waktu sedikit).
- prerequisites berisi nomor urut konsep SEBELUMNYA (mulai dari 1). Konsep pertama wajib [], setiap konsep lain minimal satu prasyarat, dan nomor prasyarat harus lebih kecil dari nomor konsep itu sendiri.
- why: 1-2 kalimat tentang kenapa konsep itu penting untuk goal ini (bukan definisi buku teks).
- mastery_criteria: 2-3 kriteria penguasaan yang bisa dibuktikan lewat jawaban, tugas, atau menjelaskan dengan kata sendiri. Bukan "membaca bab" atau "menonton video".
- goal_title: 3-8 kata, spesifik. summary: 1-2 kalimat gambaran perjalanan belajar.
- sources: HANYA boleh memakai URL dari daftar "Sumber riset yang boleh dikutip" di pesan pengguna (maksimal 2 sumber per konsep, quote maksimal 240 karakter dan diambil dari kutipan yang diberikan). Jangan pernah mengarang URL.
- Jika daftar sumber riset kosong atau tidak ada akses riset web: sources WAJIB [] untuk semua konsep, dan jangan mengklaim materi terbaru.
- Jangan menambah field lain di luar struktur di atas.`;

function formatResearch(research: ResearchResult): string {
  if (!research.available || research.sources.length === 0) {
    return "TIDAK ADA RISET WEB yang tersedia. Jangan mengklaim materi terbaru. Isi sources setiap konsep dengan [].";
  }
  const lines = [
    "Sumber riset yang boleh dikutip (hanya URL di bawah ini yang boleh masuk sources):",
  ];
  for (const [index, source] of research.sources.entries()) {
    lines.push(
      `[${index + 1}] ${source.title} — ${source.url}`,
      `    Publisher: ${source.publisher || "-"} | Diambil: ${source.fetchedAt ?? "dari hasil pencarian"}`,
      `    Kutipan: ${source.quote.slice(0, 1000)}`
    );
  }
  return lines.join("\n");
}

export function buildRoadmapMessages(
  input: Required<GoalInput>,
  research: ResearchResult
): ChatMessage[] {
  const weeklyMinutes = input.minutesPerDay * input.daysPerWeek;
  const userPrompt = [
    "Buat roadmap belajar untuk goal berikut:",
    `- Outcome: ${input.outcome}`,
    `- Level awal: ${LEVEL_LABELS[input.level]}`,
    `- Waktu belajar: ${input.minutesPerDay} menit/hari, ${input.daysPerWeek} hari/minggu (${weeklyMinutes} menit/minggu)`,
    "",
    formatResearch(research),
    "",
    "Balas hanya dengan objek JSON valid sesuai skema.",
  ].join("\n");

  return [
    { role: "system", content: ROADMAP_SYSTEM_PROMPT },
    { role: "user", content: userPrompt },
  ];
}

const GRADING_SYSTEM_PROMPT = `Kamu adalah tutor yang teliti tapi suportif untuk Shinpoku (bukan cheerleader yang selalu memuji).
Nilai jawaban belajar pemilik dengan rubrik skor 1-4:
1 = belum paham, 2 = masih goyah, 3 = cukup (lulus), 4 = mahir.
Lulus jika skor >= 3.

Kembalikan HANYA satu objek JSON valid tanpa teks lain dan tanpa pagar markdown:
{ "score": 1|2|3|4, "feedback": string, "reference_answer": string }

Aturan:
- Bahasa Indonesia; istilah teknis Inggris yang lazim boleh dipakai.
- feedback 2-4 kalimat spesifik: apa yang sudah benar, apa yang keliru/kurang, dan satu saran perbaikan. Jangan berlebihan memuji.
- reference_answer: jawaban acuan ringkas (1-3 kalimat atau potongan kode singkat) yang bisa dipakai penanya untuk membandingkan.
- Jangan mengarang fakta teknis; kalau jawaban salah, katakan dengan jelas dan beri koreksi singkat.
- Jangan menambah field lain di luar skema.`;

export interface RecallGradingInput {
  answer: string;
  conceptTitle: string;
  prompt: string;
  referenceAnswer: string;
  rubric: string;
}

export function buildRecallGradingMessages(
  input: RecallGradingInput
): ChatMessage[] {
  const userPrompt = [
    "Nilai jawaban RECALL (mengingat kembali tanpa melihat materi).",
    `Konsep: ${input.conceptTitle}`,
    `Pertanyaan: ${input.prompt}`,
    `Rubrik: ${input.rubric || "(tidak ada rubrik khusus; nilai ketepatan konsep)"}`,
    `Jawaban acuan sebelumnya: ${input.referenceAnswer || "(belum ada)"}`,
    `Jawaban pemilik: ${input.answer}`,
    "",
    "Balas hanya dengan objek JSON valid sesuai skema.",
  ].join("\n");
  return [
    { role: "system", content: GRADING_SYSTEM_PROMPT },
    { role: "user", content: userPrompt },
  ];
}

export interface TeachBackGradingInput {
  answer: string;
  conceptTitle: string;
  masteryCriteria: string[];
  prompt: string;
  why: string;
}

export function buildTeachBackGradingMessages(
  input: TeachBackGradingInput
): ChatMessage[] {
  const criteria = input.masteryCriteria
    .map((criterion, index) => `${index + 1}. ${criterion}`)
    .join("\n");
  const userPrompt = [
    "Nilai jawaban TEACH-BACK / tugas (menjelaskan konsep dengan kata sendiri).",
    `Konsep: ${input.conceptTitle}`,
    `Kenapa penting: ${input.why}`,
    "Kriteria mastery yang harus dibuktikan:",
    criteria || "(tidak ada daftar; nilai pemahaman konsep)",
    `Tugas: ${input.prompt}`,
    `Jawaban pemilik: ${input.answer}`,
    "",
    "Nilai apakah jawaban membuktikan penguasaan yang bisa dipakai (bukan sekadar hafalan definisi).",
    "Balas hanya dengan objek JSON valid sesuai skema.",
  ].join("\n");
  return [
    { role: "system", content: GRADING_SYSTEM_PROMPT },
    { role: "user", content: userPrompt },
  ];
}

interface ChatPromptContext {
  roadmap: RoadmapDto | null;
  summary: string;
}

function formatRoadmapContext(roadmap: RoadmapDto | null): string {
  if (!roadmap) {
    return "Belum ada roadmap aktif. Sarankan pemilik membuat goal & roadmap di halaman onboarding.";
  }
  const lines = [
    `Goal aktif: "${roadmap.goal.title}" — outcome: ${roadmap.goal.outcome}`,
    `Level: ${roadmap.goal.level} · ${roadmap.goal.minutesPerDay} menit/hari, ${roadmap.goal.daysPerWeek} hari/minggu`,
    "Daftar konsep (nomor, status, judul):",
  ];
  for (const concept of roadmap.concepts) {
    lines.push(`${concept.position}. [${concept.status}] ${concept.title}`);
  }
  const current =
    roadmap.concepts.find((item) => item.status === "learning") ??
    roadmap.concepts.find((item) => item.status === "available");
  if (current) {
    lines.push(`Konsep sekarang: "${current.title}" — ${current.why}`);
  }
  return lines.join("\n");
}

export function buildChatSystemPrompt(context: ChatPromptContext): string {
  const summarySection = context.summary.trim()
    ? `\nRingkasan percakapan sebelumnya (lebih lama dari 10 pesan terakhir):\n${context.summary.trim()}\n`
    : "";
  return `Kamu adalah coach belajar Shinpoku: tutor yang teliti tapi suportif, bukan cheerleader yang selalu memuji.
Fokus topik: coding/tech. Jawab ringkas, praktis, dan jujur; jangan mengarang sumber atau URL.

Konteks belajar pemilik saat ini:
${formatRoadmapContext(context.roadmap)}
${summarySection}
Kamu punya tools:
- search_web: cari info terbaru di web (Tavily). Jika hasilnya available=false, katakan riset web tidak aktif dan jangan mengklaim materi terbaru.
- fetch_page: ambil isi satu halaman web publik.
- propose_roadmap_update: usulkan perubahan roadmap. Usulan akan menunggu persetujuan pemilik di halaman Roadmap — jelaskan itu, jangan bilang sudah diterapkan.
Gunakan tool hanya bila perlu; jangan mengarang hasil tool. Setelah tool selesai, berikan jawaban akhir yang jelas.
Jawab dalam bahasa yang sama dengan pengguna (default Bahasa Indonesia).`;
}
