import { z } from "zod";
import type { GradingFeedbackDto } from "../../shared/session";
import type { ChatMessage } from "../adapters/types";
import type { Env } from "../env";
import { AIError, generateAI } from "./ai";
import { extractJsonObject } from "./roadmap";

const GRADING_ATTEMPTS = 2;
const GRADING_MAX_TOKENS = 3000;
const GRADING_TEMPERATURE = 0.2;

export const gradingSchema = z
  .object({
    score: z.number().int().min(1).max(4),
    what_right: z.string().trim().min(3).max(900),
    what_wrong: z.string().trim().min(3).max(900),
    explanation: z.string().trim().min(5).max(1800),
    reference_answer: z.string().trim().min(1).max(1500),
    next_step: z.string().trim().min(3).max(600),
  })
  .strict();

export interface GradeResult extends GradingFeedbackDto {
  feedback: string;
  passed: boolean;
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
  const {
    score,
    what_right,
    what_wrong,
    explanation,
    reference_answer,
    next_step,
  } = parsed.data;
  return {
    grade: {
      score: score as 1 | 2 | 3 | 4,
      passed: score >= 3,
      feedback: explanation,
      whatRight: what_right,
      whatWrong: what_wrong,
      explanation,
      referenceAnswer: reference_answer,
      nextStep: next_step,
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
