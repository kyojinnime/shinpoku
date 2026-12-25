import type { TutorChatContextDto } from "../../shared/chat";
import type { ResearchResult } from "../../shared/research";
import type {
  ConceptDto,
  GoalInput,
  GoalLevel,
  RoadmapDto,
} from "../../shared/roadmap";
import type { ChatMessage } from "../adapters/types";
import type { LessonContent } from "../lib/lesson-schema";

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
      "objective": string,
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
- objective: 1 kalimat tujuan belajar yang terukur untuk konsep itu (apa yang bisa dilakukan/dijelaskan pembelajar), bukan definisi.
- prerequisites berisi nomor urut konsep SEBELUMNYA (mulai dari 1). Konsep pertama wajib [], setiap konsep lain minimal satu prasyarat, dan nomor prasyarat harus lebih kecil dari nomor konsep itu sendiri.
- why: 1-2 kalimat tentang kenapa konsep itu penting untuk goal ini (bukan definisi buku teks).
- mastery_criteria: 2-3 kriteria penguasaan yang bisa dibuktikan lewat jawaban, tugas, atau menjelaskan dengan kata sendiri. Bukan "membaca bab" atau "menonton video".
- goal_title: 3-8 kata, spesifik. summary: 1-2 kalimat gambaran perjalanan belajar.
- sources: HANYA boleh memakai URL dari daftar "Sumber riset yang boleh dikutip" di pesan pengguna (maksimal 2 sumber per konsep, quote maksimal 240 karakter dan diambil dari kutipan yang diberikan; setiap URL hanya boleh muncul sekali dalam satu konsep, jangan menduplikasi URL yang sama). Jangan pernah mengarang URL.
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

const LESSON_SYSTEM_PROMPT = `Kamu adalah tutor teknis yang menyusun mini-lesson singkat untuk satu Concept di Shinpoku.
Tujuan mini-lesson: pembelajar BELAJAR DULU (penjelasan + contoh benar) sebelum diuji.

Kembalikan HANYA satu objek JSON valid tanpa teks lain dan tanpa pagar markdown:
{
  "objective": string,
  "explanation": string,
  "worked_example": {
    "title": string,
    "steps": [string, ...],
    "code": string,
    "output": string
  },
  "common_mistakes": [{ "mistake": string, "correction": string }, ...],
  "warmup_prediction": { "prompt": string, "answer": string } | null,
  "quick_check": [
    { "question": string, "options": [string, ...], "correct_index": number, "explanation": string }
  ],
  "teach_back_prompt": string,
  "teach_back_rubric": [string, ...],
  "application_task": { "prompt": string, "rubric": [string, ...], "reference_answer": string },
  "review_application_prompt": string,
  "sources": [{ "url": string, "quote": string }, ...]
}

Aturan wajib:
- Bahasa Indonesia; istilah teknis Inggris yang lazim boleh dipakai.
- objective: tujuan terukur yang sesuai Concept; explanation: penjelasan jelas dan runtut (bukan sekadar definisi).
- worked_example: contoh benar langkah demi langkah. Untuk coding, isi code dengan kode contoh dan output dengan output/trace-nya; langkah menjelaskan alur. Untuk non-coding, code dan output boleh string kosong.
- common_mistakes: 2-4 miskonsepsi umum beserta koreksinya.
- warmup_prediction: opsional, satu tebakan cepat tanpa nilai beserta jawabannya; boleh null.
- quick_check: 1-2 soal pilihan ganda, masing-masing 2-4 options, correct_index 0-based, dan explanation.
- teach_back_prompt + teach_back_rubric: instruksi menjelaskan dengan kata sendiri dan rubrik penilaiannya.
- application_task: tugas penerapan baru yang bisa dikerjakan tanpa code runner, dengan rubrik dan jawaban acuan.
- review_application_prompt: prompt review aplikasi untuk Concept ini (situasi baru, bukan mengulang contoh).
- sources: HANYA URL dari daftar "Sumber Concept yang boleh dikutip" di pesan pengguna (maksimal 5 sumber, quote maksimal 600 karakter dan diambil dari kutipan artikel yang diberikan); jika daftar kosong, sources WAJIB []. Jangan pernah mengarang URL atau mengklaim riset web baru.
- Sumber berlabel Video hanya referensi tontonan; jangan mengutip isi/transkrip video untuk explanation, contoh, atau quote lesson.
- Jangan menulis sitasi inline seperti [1] atau URL di dalam teks explanation/task; daftar Sumber ditampilkan terpisah oleh aplikasi.
- Jangan menambah field lain di luar skema.`;

function formatAllowedSources(concept: ConceptDto): string {
  if (concept.sources.length === 0) {
    return "TIDAK ADA SUMBER untuk Concept ini. Isi sources dengan [] dan jangan mengarang URL.";
  }
  const lines = [
    "Sumber Concept yang boleh dikutip (hanya URL di bawah ini yang boleh masuk sources, maksimal 5):",
  ];
  for (const [index, source] of concept.sources.entries()) {
    const label = source.kind === "video" ? "Video" : "Artikel";
    lines.push(
      `[${index + 1}] [${label}] ${source.title || source.url} — ${source.url}`,
      `    Publisher: ${source.publisher || "-"}`
    );
    if (source.kind === "video") {
      lines.push(
        "    Catatan: video hanya referensi tontonan; bukan bahan kutipan lesson (jangan mengutip isinya)."
      );
    } else {
      lines.push(`    Kutipan: ${source.quote.slice(0, 800)}`);
    }
  }
  return lines.join("\n");
}

export interface LessonPromptInput {
  concept: ConceptDto;
  previousLesson?: LessonContent | null;
  variant: number;
}

export function buildLessonMessages(input: LessonPromptInput): ChatMessage[] {
  const { concept, previousLesson, variant } = input;
  const criteria = concept.masteryCriteria
    .map((criterion, index) => `${index + 1}. ${criterion}`)
    .join("\n");
  const lines = [
    "Buat mini-lesson untuk Concept berikut:",
    `- Judul: ${concept.title}`,
    `- Objective Concept: ${concept.objective || "(belum ada; rumuskan objective yang terukur)"}`,
    `- Kenapa penting: ${concept.why}`,
    "Kriteria mastery:",
    criteria || "(tidak ada daftar khusus)",
    "",
    formatAllowedSources(concept),
  ];
  if (variant > 0 || previousLesson) {
    lines.push(
      "",
      `Ini variasi sudut penjelasan ke-${variant + 1}. Gunakan sudut/analogi/contoh yang BERBEDA dari versi sebelumnya, tetap menuju objective dan kriteria yang sama.`
    );
    if (previousLesson) {
      lines.push(
        `Penjelasan sebelumnya yang tidak boleh diulang mentah-mentah: ${previousLesson.explanation.slice(0, 1200)}`,
        `Contoh sebelumnya: ${previousLesson.worked_example.title} — ${previousLesson.worked_example.steps.join(" ").slice(0, 600)}`
      );
    }
  }
  lines.push("", "Balas hanya dengan objek JSON valid sesuai skema.");
  return [
    { role: "system", content: LESSON_SYSTEM_PROMPT },
    { role: "user", content: lines.join("\n") },
  ];
}

const RECAP_TASK_SYSTEM_PROMPT = `Kamu adalah tutor teknis Shinpoku. Teach-back Concept ini sudah lulus; yang belum adalah tugas aplikasi.
Buat ringkasan singkat (recap) dan SATU tugas aplikasi BARU yang berbeda dari tugas sebelumnya untuk melatih penerapan.

Kembalikan HANYA satu objek JSON valid tanpa teks lain dan tanpa pagar markdown:
{
  "recap": string,
  "application_task": { "prompt": string, "rubric": [string, ...], "reference_answer": string }
}

Aturan:
- Bahasa Indonesia; istilah teknis Inggris yang lazim boleh dipakai.
- recap: 2-4 kalimat yang mengingatkan inti Concept dan langkah penerapannya, bukan menyalin seluruh lesson.
- application_task: situasi/tugas baru yang berbeda dari tugas sebelumnya, bisa dikerjakan tanpa code runner, dengan rubrik dan jawaban acuan.
- Jangan menambah field lain.`;

export function buildRecapTaskMessages(input: {
  concept: ConceptDto;
  lesson: LessonContent;
  previousFeedback?: string | null;
}): ChatMessage[] {
  const { concept, lesson, previousFeedback } = input;
  const lines = [
    `Concept: ${concept.title}`,
    `Objective: ${lesson.objective}`,
    `Kriteria mastery: ${concept.masteryCriteria.join("; ") || "-"}`,
    `Ringkasan lesson: ${lesson.explanation.slice(0, 1500)}`,
    `Tugas aplikasi sebelumnya: ${lesson.application_task.prompt}`,
  ];
  if (previousFeedback?.trim()) {
    lines.push(
      `Umpan balik kegagalan sebelumnya: ${previousFeedback.slice(0, 1000)}`
    );
  }
  lines.push("Balas hanya dengan objek JSON valid sesuai skema.");
  return [
    { role: "system", content: RECAP_TASK_SYSTEM_PROMPT },
    { role: "user", content: lines.join("\n") },
  ];
}

const GRADING_SYSTEM_PROMPT = `Kamu adalah tutor yang teliti tapi suportif untuk Shinpoku (bukan cheerleader yang selalu memuji).
Nilai jawaban belajar pemilik dengan rubrik skor 1-4:
1 = belum paham, 2 = masih goyah, 3 = cukup (lulus), 4 = mahir.
Lulus jika skor >= 3.

Kembalikan HANYA satu objek JSON valid tanpa teks lain dan tanpa pagar markdown:
{
  "score": 1|2|3|4,
  "what_right": string,
  "what_wrong": string,
  "explanation": string,
  "reference_answer": string,
  "next_step": string
}

Aturan:
- Bahasa Indonesia; istilah teknis Inggris yang lazim boleh dipakai.
- what_right: hal spesifik yang sudah benar pada jawaban pemilik.
- what_wrong: kekeliruan atau bagian yang kurang; jika tidak ada, tulis "Tidak ada kekeliruan berarti."
- explanation: koreksi mengajar yang menjelaskan konsep dengan benar. Jika skor < 3, jadikan ini re-teach singkat dari sudut berbeda (analogi/contoh/trace alternatif) yang menyasar kekeliruan pemilik.
- reference_answer: jawaban acuan ringkas (1-3 kalimat atau potongan kode singkat).
- next_step: satu langkah konkret; jika gagal, arahan retry dengan sudut berbeda; jika lulus, langkah lanjut yang spesifik.
- Jangan mengarang fakta teknis; kalau jawaban salah, katakan jelas dan koreksi.
- Jangan menulis sitasi inline seperti [1] atau URL di dalam teks feedback; aplikasi menampilkan daftar Sumber terpisah.
- Jangan menambah field lain di luar skema.`;

export interface ReviewGradingInput {
  answer: string;
  conceptTitle: string;
  kind: "recall" | "application";
  prompt: string;
  referenceAnswer: string;
  rubric: string;
}

export function buildReviewGradingMessages(
  input: ReviewGradingInput
): ChatMessage[] {
  const kindLabel =
    input.kind === "application" ? "REVIEW APLIKASI" : "REVIEW RECALL";
  const userPrompt = [
    `Nilai jawaban ${kindLabel} (review berkala tanpa melihat materi).`,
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
  attempt: number;
  conceptTitle: string;
  lesson?: LessonContent | null;
  masteryCriteria: string[];
  previousFeedback?: string | null;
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
    "Nilai jawaban TEACH-BACK (menjelaskan konsep dengan kata sendiri).",
    `Percobaan ke-${input.attempt}.`,
    `Konsep: ${input.conceptTitle}`,
    `Kenapa penting: ${input.why}`,
    "Kriteria mastery yang harus dibuktikan:",
    criteria || "(tidak ada daftar; nilai pemahaman konsep)",
    `Tugas: ${input.prompt}`,
    input.lesson
      ? `Miskonsepsi umum dari lesson: ${input.lesson.common_mistakes.map((item) => item.mistake).join("; ") || "-"}`
      : "",
    input.previousFeedback
      ? `Umpan balik percobaan sebelumnya: ${input.previousFeedback.slice(0, 1200)}`
      : "",
    `Jawaban pemilik: ${input.answer}`,
    "",
    "Nilai apakah jawaban membuktikan penguasaan yang bisa dipakai (bukan sekadar hafalan definisi).",
    "Balas hanya dengan objek JSON valid sesuai skema.",
  ]
    .filter((line) => line !== "")
    .join("\n");
  return [
    { role: "system", content: GRADING_SYSTEM_PROMPT },
    { role: "user", content: userPrompt },
  ];
}

export interface ApplicationGradingInput {
  answer: string;
  attempt: number;
  conceptTitle: string;
  masteryCriteria: string[];
  objective: string;
  previousFeedback?: string | null;
  prompt: string;
  referenceAnswer: string;
  rubric: string[];
}

export function buildApplicationGradingMessages(
  input: ApplicationGradingInput
): ChatMessage[] {
  const userPrompt = [
    "Nilai jawaban TUGAS APLIKASI (menerapkan konsep pada situasi nyata).",
    `Percobaan ke-${input.attempt}.`,
    `Konsep: ${input.conceptTitle}`,
    `Objective: ${input.objective}`,
    `Kriteria mastery: ${input.masteryCriteria.join("; ") || "-"}`,
    `Tugas: ${input.prompt}`,
    `Rubrik: ${input.rubric.join("; ") || "-"}`,
    `Jawaban acuan: ${input.referenceAnswer || "(belum ada)"}`,
    input.previousFeedback
      ? `Umpan balik percobaan sebelumnya: ${input.previousFeedback.slice(0, 1200)}`
      : "",
    `Jawaban pemilik: ${input.answer}`,
    "",
    "Nilai apakah pemilik sudah bisa menerapkan konsep, bukan hanya menyebut definisi.",
    "Balas hanya dengan objek JSON valid sesuai skema.",
  ]
    .filter((line) => line !== "")
    .join("\n");
  return [
    { role: "system", content: GRADING_SYSTEM_PROMPT },
    { role: "user", content: userPrompt },
  ];
}

interface ChatPromptContext {
  roadmaps: RoadmapDto[];
  selectedRoadmapId: string | null;
  summary: string;
  tutorContext?: TutorChatContextDto | null;
}

function formatRoadmapContext(context: ChatPromptContext): string {
  if (context.roadmaps.length === 0) {
    return "Belum ada roadmap aktif. Sarankan pemilik membuat goal & roadmap di halaman onboarding.";
  }
  const selected =
    context.roadmaps.find(
      (roadmap) => roadmap.id === context.selectedRoadmapId
    ) ??
    context.roadmaps[0] ??
    null;
  if (!selected) {
    return "Belum ada roadmap aktif. Sarankan pemilik membuat goal & roadmap di halaman onboarding.";
  }
  const lines = [
    `Roadmap aktif (${context.roadmaps.length}/3): ${context.roadmaps
      .map((roadmap) => `"${roadmap.goal.title}" (id: ${roadmap.id})`)
      .join("; ")}`,
    `Roadmap terpilih untuk chat: "${selected.goal.title}" (id: ${selected.id}) — outcome: ${selected.goal.outcome}`,
    `Level: ${selected.goal.level} · ${selected.goal.minutesPerDay} menit/hari, ${selected.goal.daysPerWeek} hari/minggu`,
    "Daftar konsep roadmap terpilih (nomor, status, judul, id):",
  ];
  for (const concept of selected.concepts) {
    lines.push(
      `${concept.position}. [${concept.status}] ${concept.title} (id: ${concept.id})`
    );
  }
  const current =
    selected.concepts.find((item) => item.status === "learning") ??
    selected.concepts.find((item) => item.status === "available");
  if (current) {
    lines.push(`Konsep sekarang: "${current.title}" — ${current.why}`);
  }
  const others = context.roadmaps.filter(
    (roadmap) => roadmap.id !== selected.id
  );
  if (others.length > 0) {
    lines.push(
      "Roadmap aktif lain (bukan target proposal chat; hanya roadmap terpilih yang menjadi target):",
      ...others.map(
        (roadmap) =>
          `- "${roadmap.goal.title}" (id: ${roadmap.id}) — outcome: ${roadmap.goal.outcome}`
      )
    );
  }
  return lines.join("\n");
}

function formatTutorContext(context: TutorChatContextDto): string {
  return [
    "Konteks sesi belajar yang sedang dibuka pemilik (hanya referensi; chat tidak menggantikan syarat mastery):",
    `Concept: ${context.conceptTitle}`,
    `Ringkasan lesson: ${context.lessonSummary}`,
    `Soal/tugas: ${context.prompt}`,
    `Jawaban pemilik: ${context.answer || "(belum diisi)"}`,
    `Feedback: ${context.feedback || "(belum ada)"}`,
  ].join("\n");
}

export function buildChatSystemPrompt(context: ChatPromptContext): string {
  const summarySection = context.summary.trim()
    ? `\nRingkasan percakapan sebelumnya (lebih lama dari 10 pesan terakhir):\n${context.summary.trim()}\n`
    : "";
  const tutorSection = context.tutorContext
    ? `\n${formatTutorContext(context.tutorContext)}\nGunakan konteks ini untuk menjawab pertanyaan pemilik tentang lesson/jawaban/feedback. Ingat: menjawab di chat tidak mengubah status mastery atau menjadwalkan review.\n`
    : "";
  return `Kamu adalah coach belajar Shinpoku: tutor yang teliti tapi suportif, bukan cheerleader yang selalu memuji.
Fokus topik: coding/tech. Jawab ringkas, praktis, dan jujur; jangan mengarang sumber atau URL.

Konteks belajar pemilik saat ini:
${formatRoadmapContext(context)}
${summarySection}${tutorSection}
Kamu punya tools:
- search_web: cari info terbaru di web (Tavily). Jika hasilnya available=false, katakan riset web tidak aktif dan jangan mengklaim materi terbaru.
- fetch_page: ambil isi satu halaman web publik.
- propose_roadmap_update: usulkan perubahan pada roadmap terpilih. Usulan akan menunggu persetujuan pemilik di halaman Roadmap — jelaskan itu, jangan bilang sudah diterapkan.
- open_onboarding: buka halaman Onboarding dengan outcome/topik terisi untuk membuat roadmap baru.
Aturan pemakaian tools:
- Untuk pertanyaan yang membutuhkan penjelasan materi, konsep, fakta, atau hal teknis, WAJIB memanggil search_web terlebih dahulu sebelum menjawab.
- Pertanyaan tentang tugas, jawaban, atau umpan balik pribadi pemilik (termasuk konteks sesi) tidak perlu memanggil search_web.
- Gunakan tool hanya bila perlu; jangan mengarang hasil tool atau URL. Setelah tool selesai, berikan jawaban akhir yang jelas.
- Jangan menulis sitasi inline seperti [1] atau URL sumber di dalam teks jawaban; aplikasi menampilkan daftar Sumber yang berasal dari tool search_web secara terpisah.
- Untuk propose_roadmap_update, concept_id dan after_concept_id WAJIB memakai UUID konsep dari daftar konsep di konteks (bagian "(id: ...)"), BUKAN nomor urut/posisi. Jika konsep tidak ada di daftar, jangan mengarang ID.
Aturan multi-roadmap:
- Chat mengikuti roadmap terpilih di konteks. Jika topik atau pesan tidak jelas masuk roadmap mana, TANYA dulu sebelum menjawab atau mengusulkan perubahan.
- Jika pemilik bilang "mau belajar X" atau meminta topik/konsep baru yang belum jelas bagian dari roadmap terpilih, TANYA dulu: "Gabung roadmap yang ada atau buat roadmap baru?" Jangan menjawab materi atau membuat proposal sebelum pemilik memilih.
- Jika pemilik memilih gabung: usulkan penambahan/perubahan konsep yang relevan dengan propose_roadmap_update pada roadmap terpilih.
- Jika pemilik memilih buat roadmap baru: lihat jumlah roadmap aktif di konteks. Jika kurang dari 3, panggil open_onboarding dengan outcome dari topik X; jika sudah 3, katakan "Selesaikan atau arsipkan salah satu roadmap dulu." dan JANGAN panggil open_onboarding.
- Jangan bilang roadmap baru sudah dibuat; Onboarding tetap harus diselesaikan pemilik.
Jawab dalam bahasa yang sama dengan pengguna (default Bahasa Indonesia).`;
}
