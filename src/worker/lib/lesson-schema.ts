import { z } from "zod";

const HTTP_URL = /^https?:\/\//iu;

function isParsableHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

const httpUrl = z
  .string()
  .trim()
  .min(8)
  .max(600)
  .refine((value) => HTTP_URL.test(value) && isParsableHttpUrl(value), {
    message: "URL harus http(s) valid",
  });

const quickCheckSchema = z
  .object({
    question: z.string().trim().min(5).max(500),
    options: z.array(z.string().trim().min(1).max(300)).min(2).max(4),
    correct_index: z.number().int().min(0).max(3),
    explanation: z.string().trim().min(5).max(1000),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.correct_index >= value.options.length) {
      context.addIssue({
        code: "custom",
        message: "correct_index harus menunjuk salah satu options",
        path: ["correct_index"],
      });
    }
  });

export const lessonContentSchema = z
  .object({
    objective: z.string().trim().min(10).max(400),
    explanation: z.string().trim().min(20).max(4000),
    worked_example: z
      .object({
        title: z.string().trim().min(3).max(200),
        steps: z.array(z.string().trim().min(3).max(600)).min(1).max(8),
        code: z.string().max(6000).optional().default(""),
        output: z.string().max(3000).optional().default(""),
      })
      .strict(),
    common_mistakes: z
      .array(
        z
          .object({
            mistake: z.string().trim().min(5).max(600),
            correction: z.string().trim().min(5).max(600),
          })
          .strict()
      )
      .max(5),
    warmup_prediction: z
      .object({
        prompt: z.string().trim().min(5).max(600),
        answer: z.string().trim().min(1).max(1000),
      })
      .strict()
      .nullable()
      .default(null),
    quick_check: z.array(quickCheckSchema).max(2),
    teach_back_prompt: z.string().trim().min(10).max(800),
    teach_back_rubric: z.array(z.string().trim().min(3).max(250)).min(1).max(5),
    application_task: z
      .object({
        prompt: z.string().trim().min(10).max(1200),
        rubric: z.array(z.string().trim().min(3).max(250)).min(1).max(5),
        reference_answer: z.string().trim().min(1).max(1500),
      })
      .strict(),
    review_application_prompt: z.string().trim().min(10).max(800),
    sources: z
      .array(
        z
          .object({
            url: httpUrl,
            quote: z.string().trim().max(600).optional().default(""),
          })
          .strict()
      )
      .max(5),
  })
  .strict();

export type LessonContent = z.infer<typeof lessonContentSchema>;

export interface LessonDraftValidation {
  ok: boolean;
  reason?: string;
  value?: LessonContent;
}

/**
 * Validasi output AI lesson: bentuk zod + jumlah soal + sumber hanya dari
 * daftar URL yang diizinkan (hasil riset yang tersimpan di Concept).
 */
export function validateLessonDraft(
  raw: unknown,
  allowedSourceUrls: Set<string>
): LessonDraftValidation {
  const parsed = lessonContentSchema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .slice(0, 3)
      .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
      .join("; ");
    return { ok: false, reason: `Skema lesson tidak sesuai (${detail})` };
  }
  const lesson = parsed.data;
  if (lesson.quick_check.length < 1) {
    return { ok: false, reason: "quick_check minimal berisi 1 soal" };
  }
  if (lesson.common_mistakes.length < 1) {
    return { ok: false, reason: "common_mistakes minimal berisi 1 item" };
  }
  const seenSources = new Set<string>();
  for (const source of lesson.sources) {
    if (!allowedSourceUrls.has(source.url)) {
      return {
        ok: false,
        reason: `URL sumber tidak berasal dari sumber Concept: ${source.url}`,
      };
    }
    if (seenSources.has(source.url)) {
      return { ok: false, reason: `Sumber duplikat: ${source.url}` };
    }
    seenSources.add(source.url);
  }
  return { ok: true, value: lesson };
}
