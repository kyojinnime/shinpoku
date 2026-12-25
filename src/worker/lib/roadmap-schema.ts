import { z } from "zod";

const HTTP_URL = /^https?:\/\//iu;

const sourceDraftSchema = z
  .object({
    url: z
      .string()
      .trim()
      .min(8)
      .max(600)
      .refine((value) => HTTP_URL.test(value) && isParsableUrl(value), {
        message: "URL sumber harus http(s) valid",
      }),
    quote: z.string().trim().max(300).optional().default(""),
  })
  .strict();

const conceptDraftSchema = z
  .object({
    title: z.string().trim().min(2).max(120),
    objective: z.string().trim().min(10).max(400),
    why: z.string().trim().min(10).max(600),
    mastery_criteria: z.array(z.string().trim().min(3).max(200)).min(1).max(5),
    prerequisites: z.array(z.number().int().min(1).max(20)).max(4),
    sources: z.array(sourceDraftSchema).max(3).optional().default([]),
  })
  .strict();

export const roadmapDraftSchema = z
  .object({
    goal_title: z.string().trim().min(3).max(100),
    summary: z.string().trim().min(10).max(600),
    concepts: z.array(conceptDraftSchema).min(3).max(10),
  })
  .strict();

export type RoadmapDraft = z.infer<typeof roadmapDraftSchema>;
export type RoadmapConceptDraft = RoadmapDraft["concepts"][number];

function isParsableUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export type DraftValidation =
  { draft: RoadmapDraft; ok: true } | { ok: false; reason: string };

function conceptProblem(
  concept: RoadmapDraft["concepts"][number],
  index: number,
  allowedSourceUrls: Set<string> | null
): string | null {
  const prerequisiteSet = new Set(concept.prerequisites);
  if (prerequisiteSet.size !== concept.prerequisites.length) {
    return `Prasyarat duplikat pada konsep ke-${index + 1}`;
  }
  if (index === 0 && concept.prerequisites.length > 0) {
    return "Konsep pertama tidak boleh punya prasyarat";
  }
  if (index > 0 && concept.prerequisites.length === 0) {
    return `Konsep ke-${index + 1} harus punya minimal satu prasyarat`;
  }
  if (concept.prerequisites.some((prerequisite) => prerequisite > index)) {
    return `Prasyarat konsep ke-${index + 1} harus merujuk konsep sebelumnya (1..${index})`;
  }
  return sourceProblem(concept.sources, index, allowedSourceUrls);
}

function sourceProblem(
  sources: RoadmapDraft["concepts"][number]["sources"],
  index: number,
  allowedSourceUrls: Set<string> | null
): string | null {
  if (!allowedSourceUrls) {
    return sources.length > 0
      ? "Tanpa riset web, sources setiap konsep harus kosong"
      : null;
  }
  const seenSources = new Set<string>();
  for (const source of sources) {
    if (!allowedSourceUrls.has(source.url)) {
      return `URL sumber tidak berasal dari hasil riset: ${source.url}`;
    }
    if (seenSources.has(source.url)) {
      return `Sumber duplikat pada konsep ke-${index + 1}`;
    }
    seenSources.add(source.url);
  }
  return null;
}

function semanticReason(
  draft: RoadmapDraft,
  allowedSourceUrls: Set<string> | null
): string | null {
  const seenTitles = new Set<string>();
  for (const [index, concept] of draft.concepts.entries()) {
    const key = concept.title.toLowerCase();
    if (seenTitles.has(key)) {
      return `Judul konsep duplikat: "${concept.title}"`;
    }
    seenTitles.add(key);
    const problem = conceptProblem(concept, index, allowedSourceUrls);
    if (problem) {
      return problem;
    }
  }
  return null;
}

function dedupeSources(
  sources: RoadmapDraft["concepts"][number]["sources"]
): RoadmapDraft["concepts"][number]["sources"] {
  const seen = new Set<string>();
  return sources.filter((source) => {
    if (seen.has(source.url)) {
      return false;
    }
    seen.add(source.url);
    return true;
  });
}

/**
 * Validasi draft roadmap dari AI: bentuk (zod) + aturan semantik
 * (urutan prasyarat, judul unik, sumber hanya dari hasil riset).
 * URL sumber duplikat dalam satu konsep didedupe agar output AI yang mengulang
 * URL yang sama tidak menggagalkan seluruh pembuatan roadmap.
 */
export function validateRoadmapDraft(
  raw: unknown,
  allowedSourceUrls: Set<string> | null
): DraftValidation {
  const parsed = roadmapDraftSchema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .slice(0, 3)
      .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
      .join("; ");
    return { ok: false, reason: `Skema JSON tidak sesuai (${detail})` };
  }
  const draft: RoadmapDraft = {
    ...parsed.data,
    concepts: parsed.data.concepts.map((concept) => ({
      ...concept,
      sources: dedupeSources(concept.sources),
    })),
  };
  const reason = semanticReason(draft, allowedSourceUrls);
  if (reason) {
    return { ok: false, reason };
  }
  return { ok: true, draft };
}
