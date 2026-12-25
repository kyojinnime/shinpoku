import { z } from "zod";
import { roadmapPatchSchema } from "./proposal-schema";

const httpUrl = z
  .string()
  .trim()
  .min(1, "Base URL wajib diisi")
  .max(500, "Base URL terlalu panjang")
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  }, "Base URL harus URL http(s) yang valid");

export const providerInputSchema = z
  .object({
    name: z.string().trim().min(1, "Nama wajib diisi").max(80),
    protocol: z.enum(["openai", "anthropic"]),
    baseUrl: httpUrl,
    model: z.string().trim().min(1, "Model wajib diisi").max(160),
    apiKey: z.string().trim().max(4096).optional(),
    priceIn: z.number().finite().min(0).max(100_000).optional(),
    priceOut: z.number().finite().min(0).max(100_000).optional(),
    enabled: z.boolean().optional(),
    priority: z.number().int().min(-1000).max(1000).optional(),
  })
  .strict();

const roadmapIdField = z.string().trim().min(1).max(80).optional();

export const selfCheckSchema = z
  .object({
    answerId: z.string().min(1).max(80),
    passed: z.boolean(),
    roadmapId: roadmapIdField,
  })
  .strict();

export const tutorChatContextSchema = z
  .object({
    answer: z.string().trim().max(4000),
    conceptTitle: z.string().trim().min(1).max(200),
    feedback: z.string().trim().max(2500),
    lessonSummary: z.string().trim().min(1).max(1600),
    prompt: z.string().trim().min(1).max(1500),
  })
  .strict();

export const chatInputSchema = z
  .object({
    message: z
      .string()
      .trim()
      .min(1, "Pesan tidak boleh kosong")
      .max(4000, "Pesan terlalu panjang (maks 4000 karakter)"),
    context: tutorChatContextSchema.optional(),
  })
  .strict();

export const recallAnswerSchema = z
  .object({
    reviewItemId: z.string().min(1).max(80),
    answer: z.string().trim().min(1, "Jawaban wajib diisi").max(4000),
    roadmapId: roadmapIdField,
  })
  .strict();

export const teachBackAnswerSchema = z
  .object({
    answer: z.string().trim().min(1, "Jawaban wajib diisi").max(6000),
    roadmapId: roadmapIdField,
  })
  .strict();

export const applicationAnswerSchema = teachBackAnswerSchema;

export const quickCheckAnswerSchema = z
  .object({
    questionIndex: z.number().int().min(0).max(1),
    optionIndex: z.number().int().min(0).max(3),
    roadmapId: roadmapIdField,
  })
  .strict();

export const goalInputSchema = z
  .object({
    outcome: z
      .string()
      .trim()
      .min(10, "Ceritakan goal belajar minimal 10 karakter")
      .max(1000),
    level: z.enum(["pemula", "pernah_belajar", "paham_dasar"]),
    minutesPerDay: z.number().int().min(5).max(240).optional(),
    daysPerWeek: z.number().int().min(1).max(7).optional(),
  })
  .strict();

export const researchInputSchema = z
  .object({
    queries: z
      .array(z.string().trim().min(1).max(240))
      .min(1, "Minimal satu query")
      .max(5, "Maksimal 5 query"),
    maxSearches: z.number().int().min(1).max(5).optional(),
    maxPages: z.number().int().min(1).max(3).optional(),
  })
  .strict();

export const chatLogInputSchema = z
  .object({
    role: z.enum(["user", "assistant"]),
    content: z
      .string()
      .trim()
      .min(1, "Konten tidak boleh kosong")
      .max(6000, "Konten terlalu panjang (maks 6000 karakter)"),
  })
  .strict();

export const integrationProposalSchema = z
  .object({
    roadmap_id: z.string().trim().min(1).max(80).optional(),
    summary: z.string().trim().min(5).max(300),
    patch: roadmapPatchSchema,
  })
  .strict();

export const settingsUpdateSchema = z
  .object({
    activeProviderId: z.string().min(1).nullable().optional(),
    budgetCapUsd: z.number().finite().min(0).max(100_000).optional(),
    timezone: z.string().trim().min(1).max(80).optional(),
    tavilyKey: z.string().trim().max(4096).optional(),
  })
  .strict();

export function isValidTimezone(timezone: string): boolean {
  try {
    return (
      new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(0) !== ""
    );
  } catch {
    return false;
  }
}
