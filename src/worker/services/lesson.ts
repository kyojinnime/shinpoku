import { z } from "zod";
import type { ConceptDto, ConceptSourceDto } from "../../shared/roadmap";
import type { ApplicationTaskDto, LessonDto } from "../../shared/session";
import type { ChatMessage } from "../adapters/types";
import { firstRow, nowIso, runQuery } from "../db";
import type { Env } from "../env";
import type { LessonContent } from "../lib/lesson-schema";
import { lessonContentSchema, validateLessonDraft } from "../lib/lesson-schema";
import { AIError, generateAI } from "./ai";
import { buildLessonMessages, buildRecapTaskMessages } from "./prompts";
import { conceptResearchQueries, researchTopic } from "./research";
import {
  extractJsonObject,
  getConceptSources,
  saveConceptSources,
} from "./roadmap";

const LESSON_ATTEMPTS = 2;
const LESSON_MAX_TOKENS = 6144;
const LESSON_TEMPERATURE = 0.4;
const RECAP_MAX_TOKENS = 1200;
const RECAP_TEMPERATURE = 0.4;
const MAX_LESSON_SOURCES = 5;
const CONCEPT_RESEARCH_PAGES = 3;

export interface ConceptLessonRow {
  concept_id: string;
  content: string;
  created_at: string;
  is_fallback: number;
  needs_regeneration: number;
  updated_at: string;
  variant: number;
}

export interface EnsuredLesson {
  content: LessonContent;
  isFallback: boolean;
  triedUpgrade: boolean;
}

/** Pilih maksimal 5 sumber untuk ditampilkan; video tetap diutamakan bila ada. */
export function selectConceptSources(
  sources: ConceptSourceDto[],
  limit = MAX_LESSON_SOURCES
): ConceptSourceDto[] {
  if (sources.length <= limit) {
    return [...sources];
  }
  const video = sources.find((source) => source.kind === "video");
  const articles = sources.filter((source) => source.kind !== "video");
  if (!video) {
    return articles.slice(0, limit);
  }
  return [...articles.slice(0, Math.max(0, limit - 1)), video];
}

const recapTaskSchema = z
  .object({
    recap: z.string().trim().min(20).max(1000),
    application_task: z
      .object({
        prompt: z.string().trim().min(10).max(1200),
        rubric: z.array(z.string().trim().min(3).max(250)).min(1).max(5),
        reference_answer: z.string().trim().min(1).max(1500),
      })
      .strict(),
  })
  .strict();

function parseStoredLesson(raw: string): LessonContent | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    const checked = lessonContentSchema.safeParse(parsed);
    return checked.success ? checked.data : null;
  } catch {
    return null;
  }
}

export function getConceptLessonRow(
  db: D1Database,
  conceptId: string
): Promise<ConceptLessonRow | null> {
  return firstRow<ConceptLessonRow>(
    db,
    "SELECT * FROM concept_lessons WHERE concept_id = ?",
    conceptId
  );
}

async function saveLesson(
  db: D1Database,
  conceptId: string,
  input: {
    content: LessonContent;
    isFallback: boolean;
    needsRegeneration: boolean;
    variant: number;
  }
): Promise<void> {
  const now = nowIso();
  await runQuery(
    db,
    "INSERT INTO concept_lessons (concept_id, content, is_fallback, needs_regeneration, variant, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(concept_id) DO UPDATE SET content = excluded.content, is_fallback = excluded.is_fallback, needs_regeneration = excluded.needs_regeneration, variant = excluded.variant, updated_at = excluded.updated_at WHERE concept_lessons.is_fallback = 1 OR excluded.is_fallback = 0",
    conceptId,
    JSON.stringify(input.content),
    input.isFallback ? 1 : 0,
    input.needsRegeneration ? 1 : 0,
    input.variant,
    now,
    now
  );
}

function criteriaFor(concept: ConceptDto): string[] {
  const cleaned = concept.masteryCriteria
    .map((item) => item.trim())
    .filter((item) => item.length >= 3);
  return cleaned.length > 0
    ? cleaned
    : [`Menjelaskan ${concept.title} dengan kata sendiri dan memberi contoh.`];
}

/** Fallback jujur dari informasi Concept yang tersimpan; tanpa mengarang URL. */
export function buildFallbackLesson(concept: ConceptDto): LessonContent {
  const criteria = criteriaFor(concept);
  const objectiveBase =
    concept.objective.trim() ||
    `Memahami dan menerapkan ${concept.title} secara mandiri.`;
  const objective =
    objectiveBase.length >= 10
      ? objectiveBase
      : `Memahami dan menerapkan ${concept.title} secara mandiri.`;
  const why =
    concept.why.trim() ||
    `Konsep ${concept.title} penting untuk goal belajar ini.`;
  const explanation = [
    `Konsep ini penting karena: ${why}`,
    `Kriteria penguasaan: ${criteria.join("; ")}.`,
    "Mini-lesson AI belum tersedia; pelajari inti konsep dari alasan dan kriteria di atas, lalu jelaskan dengan kata sendiri.",
  ].join(" ");
  const steps =
    criteria.length >= 1 ? criteria : ["Terapkan konsep pada contoh nyata."];
  return {
    objective,
    explanation,
    worked_example: {
      title: `Panduan belajar ${concept.title}`,
      steps,
      code: "",
      output: "",
    },
    common_mistakes: [],
    warmup_prediction: null,
    quick_check: [],
    teach_back_prompt: `Jelaskan "${concept.title}" dengan kata-katamu sendiri dan berikan satu contoh nyata.`,
    teach_back_rubric: criteria,
    application_task: {
      prompt: `Terapkan "${concept.title}" pada situasi nyata yang relevan, lalu jelaskan langkah dan alasanmu.`,
      rubric: criteria,
      reference_answer:
        "Jawaban acuan AI belum tersedia. Gunakan kriteria mastery untuk memeriksa jawabanmu.",
    },
    review_application_prompt: `Terapkan "${concept.title}" pada situasi baru dan jelaskan langkah-langkahmu.`,
    sources: selectConceptSources(concept.sources).map((source) => ({
      url: source.url,
      quote: source.quote.slice(0, 600),
    })),
  };
}

async function researchConceptIfNeeded(
  env: Pick<Env, "APP_SECRET" | "DB">,
  concept: ConceptDto
): Promise<boolean> {
  const marker = await firstRow<{ researched_at: string | null }>(
    env.DB,
    "SELECT researched_at FROM concepts WHERE id = ?",
    concept.id
  );
  if (!marker || marker.researched_at !== null) {
    return false;
  }
  try {
    const { queries, videoQuery } = conceptResearchQueries(concept);
    const research = await researchTopic(env.DB, env.APP_SECRET, {
      queries,
      maxSearches: 1,
      maxPages: CONCEPT_RESEARCH_PAGES,
      videoQuery,
    });
    if (research.sources.length > 0) {
      await saveConceptSources(env.DB, concept.id, research.sources);
    }
    concept.sources = await getConceptSources(env.DB, concept.id);
  } catch {
    // Riset gagal tidak boleh menggagalkan pembuatan lesson.
  }
  await runQuery(
    env.DB,
    "UPDATE concepts SET researched_at = ? WHERE id = ?",
    nowIso(),
    concept.id
  );
  return true;
}

export function lessonToDto(
  content: LessonContent,
  concept: ConceptDto,
  isFallback: boolean
): LessonDto {
  return {
    objective: content.objective,
    explanation: content.explanation,
    workedExample: {
      title: content.worked_example.title,
      steps: content.worked_example.steps,
      code: content.worked_example.code,
      output: content.worked_example.output,
    },
    commonMistakes: content.common_mistakes.map((item) => ({
      mistake: item.mistake,
      correction: item.correction,
    })),
    warmupPrediction: content.warmup_prediction
      ? {
          prompt: content.warmup_prediction.prompt,
          answer: content.warmup_prediction.answer,
        }
      : null,
    quickCheck: content.quick_check.map((item) => ({
      question: item.question,
      options: item.options,
    })),
    teachBackPrompt: content.teach_back_prompt,
    teachBackRubric: content.teach_back_rubric,
    applicationTask: {
      prompt: content.application_task.prompt,
      rubric: content.application_task.rubric,
      referenceAnswer: content.application_task.reference_answer,
    },
    sources: selectConceptSources(concept.sources).map((source) => ({
      ...source,
      quote: source.quote.slice(0, 600),
    })),
    isFallback,
  };
}

function parseLessonOutput(
  text: string,
  allowedSourceUrls: Set<string>
): { content?: LessonContent; reason?: string } {
  const extracted = extractJsonObject(text);
  if (!extracted.ok) {
    return { reason: extracted.reason };
  }
  const validated = validateLessonDraft(extracted.value, allowedSourceUrls);
  if (!(validated.ok && validated.value)) {
    return { reason: validated.reason ?? "Lesson tidak valid" };
  }
  return { content: validated.value };
}

async function generateLessonContent(
  env: Pick<Env, "APP_SECRET" | "DB">,
  concept: ConceptDto,
  options: { previousLesson?: LessonContent | null; variant: number }
): Promise<
  { ok: true; content: LessonContent } | { ok: false; reason: string }
> {
  const allowedSourceUrls = new Set(
    concept.sources.map((source) => source.url)
  );
  const baseMessages = buildLessonMessages({
    concept,
    previousLesson: options.previousLesson ?? null,
    variant: options.variant,
  });
  let messages: ChatMessage[] = baseMessages;
  let lastReason = "tidak diketahui";

  for (let attempt = 0; attempt < LESSON_ATTEMPTS; attempt += 1) {
    try {
      // biome-ignore lint/performance/noAwaitInLoops: retry lesson harus berurutan setelah output pertama divalidasi
      const result = await generateAI(env, {
        purpose: "lesson",
        messages,
        maxTokens: LESSON_MAX_TOKENS,
        temperature: LESSON_TEMPERATURE,
      });
      const parsed = parseLessonOutput(result.text, allowedSourceUrls);
      if (parsed.content) {
        return { ok: true, content: parsed.content };
      }
      lastReason = parsed.reason ?? lastReason;
      messages = [
        ...baseMessages,
        { role: "assistant", content: result.text },
        {
          role: "user",
          content: `Output sebelumnya tidak valid: ${lastReason}. Kembalikan HANYA objek JSON valid sesuai skema, tanpa teks lain atau pagar markdown.`,
        },
      ];
    } catch (error) {
      if (error instanceof AIError) {
        return { ok: false, reason: error.message };
      }
      return { ok: false, reason: "Gagal membuat lesson" };
    }
  }
  return { ok: false, reason: lastReason };
}

/**
 * Ambil lesson dari cache atau buat lazy. Fallback disimpan bertanda; pada sesi
 * berikutnya (allowUpgrade) dicoba di-upgrade sekali.
 */
export async function ensureConceptLesson(
  env: Pick<Env, "APP_SECRET" | "DB">,
  concept: ConceptDto,
  options: { allowUpgrade: boolean; variant: number }
): Promise<EnsuredLesson> {
  const researched = await researchConceptIfNeeded(env, concept);
  const row = await getConceptLessonRow(env.DB, concept.id);
  const storedContent = row ? parseStoredLesson(row.content) : null;

  if (row && storedContent) {
    if (researched) {
      const generated = await generateLessonContent(env, concept, {
        previousLesson: null,
        variant: options.variant,
      });
      if (generated.ok) {
        await saveLesson(env.DB, concept.id, {
          content: generated.content,
          isFallback: false,
          needsRegeneration: false,
          variant: options.variant,
        });
        return {
          content: generated.content,
          isFallback: false,
          triedUpgrade: true,
        };
      }
      return {
        content: storedContent,
        isFallback: row.is_fallback === 1,
        triedUpgrade: true,
      };
    }
    if (row.needs_regeneration === 1) {
      const generated = await generateLessonContent(env, concept, {
        previousLesson: storedContent,
        variant: options.variant,
      });
      if (generated.ok) {
        await saveLesson(env.DB, concept.id, {
          content: generated.content,
          isFallback: false,
          needsRegeneration: false,
          variant: options.variant,
        });
        return {
          content: generated.content,
          isFallback: false,
          triedUpgrade: true,
        };
      }
      const fallback = buildFallbackLesson(concept);
      await saveLesson(env.DB, concept.id, {
        content: fallback,
        isFallback: true,
        needsRegeneration: false,
        variant: options.variant,
      });
      return { content: fallback, isFallback: true, triedUpgrade: true };
    }
    if (row.is_fallback === 1 && options.allowUpgrade) {
      const generated = await generateLessonContent(env, concept, {
        previousLesson: storedContent,
        variant: options.variant,
      });
      if (generated.ok) {
        await saveLesson(env.DB, concept.id, {
          content: generated.content,
          isFallback: false,
          needsRegeneration: false,
          variant: options.variant,
        });
        return {
          content: generated.content,
          isFallback: false,
          triedUpgrade: true,
        };
      }
      return {
        content: storedContent,
        isFallback: true,
        triedUpgrade: true,
      };
    }
    return {
      content: storedContent,
      isFallback: row.is_fallback === 1,
      triedUpgrade: false,
    };
  }

  const generated = await generateLessonContent(env, concept, {
    variant: options.variant,
  });
  if (generated.ok) {
    await saveLesson(env.DB, concept.id, {
      content: generated.content,
      isFallback: false,
      needsRegeneration: false,
      variant: options.variant,
    });
    return {
      content: generated.content,
      isFallback: false,
      triedUpgrade: false,
    };
  }
  const fallback = buildFallbackLesson(concept);
  await saveLesson(env.DB, concept.id, {
    content: fallback,
    isFallback: true,
    needsRegeneration: false,
    variant: options.variant,
  });
  return { content: fallback, isFallback: true, triedUpgrade: false };
}

function parseRecapTask(text: string): {
  recap?: string;
  applicationTask?: ApplicationTaskDto;
  reason?: string;
} {
  const extracted = extractJsonObject(text);
  if (!extracted.ok) {
    return { reason: extracted.reason };
  }
  const parsed = recapTaskSchema.safeParse(extracted.value);
  if (!parsed.success) {
    return { reason: "Skema recap/tugas tidak sesuai" };
  }
  return {
    recap: parsed.data.recap,
    applicationTask: {
      prompt: parsed.data.application_task.prompt,
      rubric: parsed.data.application_task.rubric,
      referenceAnswer: parsed.data.application_task.reference_answer,
    },
  };
}

/** Buat ringkasan + tugas aplikasi baru untuk lanjutan hari berikutnya. */
export async function generateRecapAndTask(
  env: Pick<Env, "APP_SECRET" | "DB">,
  concept: ConceptDto,
  lesson: LessonContent,
  previousFeedback?: string | null
): Promise<{ recap: string; applicationTask: ApplicationTaskDto }> {
  const baseMessages = buildRecapTaskMessages({
    concept,
    lesson,
    previousFeedback,
  });
  let messages: ChatMessage[] = baseMessages;

  for (let attempt = 0; attempt < LESSON_ATTEMPTS; attempt += 1) {
    try {
      // biome-ignore lint/performance/noAwaitInLoops: retry recap/tugas harus berurutan setelah validasi
      const result = await generateAI(env, {
        purpose: "lesson",
        messages,
        maxTokens: RECAP_MAX_TOKENS,
        temperature: RECAP_TEMPERATURE,
      });
      const parsed = parseRecapTask(result.text);
      if (parsed.recap && parsed.applicationTask) {
        return {
          recap: parsed.recap,
          applicationTask: parsed.applicationTask,
        };
      }
      messages = [
        ...baseMessages,
        { role: "assistant", content: result.text },
        {
          role: "user",
          content:
            "Output sebelumnya tidak valid. Kembalikan HANYA objek JSON valid sesuai skema, tanpa teks lain atau pagar markdown.",
        },
      ];
    } catch {
      break;
    }
  }

  const fallbackRecap =
    `${lesson.objective} ${lesson.explanation.slice(0, 320)}`.trim();
  return {
    recap: fallbackRecap,
    applicationTask: {
      prompt: lesson.application_task.prompt,
      rubric: lesson.application_task.rubric,
      referenceAnswer: lesson.application_task.reference_answer,
    },
  };
}

/** Prompt/rubrik/referensi review sesuai jenis, dari lesson atau fallback item lama. */
export function reviewContentForKind(
  kind: "recall" | "application",
  lesson: LessonContent | null,
  fallback: { prompt: string; referenceAnswer: string; rubric: string }
): { prompt: string; referenceAnswer: string; rubric: string } {
  if (!lesson) {
    return fallback;
  }
  if (kind === "recall") {
    return {
      prompt: lesson.teach_back_prompt,
      rubric: lesson.teach_back_rubric.join("; "),
      referenceAnswer: "",
    };
  }
  return {
    prompt: lesson.review_application_prompt,
    rubric: lesson.application_task.rubric.join("; "),
    referenceAnswer: lesson.application_task.reference_answer,
  };
}

export function parseStoredLessonForReview(raw: string): LessonContent | null {
  return parseStoredLesson(raw);
}

export function conceptNeedsFullLesson(lesson: LessonContent | null): boolean {
  return !lesson || lesson.quick_check.length === 0;
}
