import type { ResearchResult } from "../../shared/research";
import type { GoalInput, GoalLevel } from "../../shared/roadmap";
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
