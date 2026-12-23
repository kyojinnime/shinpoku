import { z } from "zod";
import type { ChatMessage } from "../adapters/types";
import type { Env } from "../env";
import { AIError, generateAI } from "./ai";
import { extractJsonObject } from "./roadmap";

const GRADING_ATTEMPTS = 2;
const GRADING_MAX_TOKENS = 900;
const GRADING_TEMPERATURE = 0.2;

export const gradingSchema = z
  .object({
    score: z.number().int().min(1).max(4),
    feedback: z.string().trim().min(5).max(1500),
    reference_answer: z.string().trim().min(1).max(1200),
  })
  .strict();

export interface GradeResult {
  feedback: string;
  passed: boolean;
  referenceAnswer: string;
  score: 1 | 2 | 3 | 4;
}

function parseGrade(text: string): { grade?: GradeResult; reason?: string } {
  const extracted = extractJsonObject(text);
  if (!extracted.ok) {
    return { reason: extracted.reason };
  }
  const parsed = gradingSchema.safeParse(extracted.value);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .slice(0, 3)
      .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
      .join("; ");
    return { reason: `Skema penilaian tidak sesuai (${detail})` };
  }
  const { score, feedback, reference_answer } = parsed.data;
  return {
    grade: {
      score: score as 1 | 2 | 3 | 4,
      feedback,
      referenceAnswer: reference_answer,
      passed: score >= 3,
    },
  };
}

/** Minta AI menilai jawaban (skor 1–4); retry sekali jika output tidak valid. */
export async function gradeAnswer(
  env: Pick<Env, "APP_SECRET" | "DB">,
  baseMessages: ChatMessage[]
): Promise<GradeResult> {
  let messages = baseMessages;
  let lastReason = "tidak diketahui";

  for (let attempt = 0; attempt < GRADING_ATTEMPTS; attempt += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: retry penilaian harus berurutan setelah output pertama divalidasi
    const result = await generateAI(env, {
      purpose: "feedback",
      messages,
      maxTokens: GRADING_MAX_TOKENS,
      temperature: GRADING_TEMPERATURE,
    });
    const parsed = parseGrade(result.text);
    if (parsed.grade) {
      return parsed.grade;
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
  }

  throw new AIError(
    "invalid_ai_output",
    `AI tidak menghasilkan penilaian yang valid setelah ${GRADING_ATTEMPTS} percobaan: ${lastReason}`,
    502,
    { reason: lastReason }
  );
}
