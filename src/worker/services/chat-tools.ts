import { z } from "zod";
import type { ConceptSourceDto } from "../../shared/roadmap";
import type { ToolDefinition } from "../adapters";
import type { Env } from "../env";
import { proposeToolArgsSchema } from "../lib/proposal-schema";
import { createProposal, ProposalError } from "./proposals";
import { fetchPublicPage, researchTopic } from "./research";
import {
  countActiveRoadmaps,
  getSelectedRoadmap,
  MAX_ACTIVE_ROADMAPS,
} from "./roadmap";

export interface ChatToolState {
  onboardingOutcome: string | null;
  proposalIds: string[];
  searchCount: number;
  sources: ConceptSourceDto[];
}

export const MAX_SEARCH_PER_MESSAGE = 2;
export const MAX_CHAT_SOURCES = 5;
const FETCH_TEXT_LIMIT = 4000;
const SEARCH_QUOTE_LIMIT = 500;

export const CHAT_TOOLS: ToolDefinition[] = [
  {
    name: "search_web",
    description:
      "Cari informasi terbaru di web melalui Tavily. Mengembalikan sumber + kutipan. Kalau available=false, riset web tidak tersedia: jangan mengarang sumber.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Kueri pencarian yang spesifik.",
        },
        max_results: {
          type: "integer",
          minimum: 1,
          maximum: 5,
          description: "Jumlah halaman yang diambil (1-3).",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "fetch_page",
    description:
      "Ambil isi teks satu halaman web publik (http/https) untuk dibaca.",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "URL halaman publik http/https." },
      },
      required: ["url"],
      additionalProperties: false,
    },
  },
  {
    name: "propose_roadmap_update",
    description:
      "Usulkan perubahan pada roadmap terpilih (update_concept, add_concept, remove_concept). Proposal akan menunggu persetujuan pemilik di halaman Roadmap; tidak langsung diterapkan.",
    parameters: {
      type: "object",
      properties: {
        summary: {
          type: "string",
          description: "Ringkasan singkat alasan usulan perubahan.",
        },
        operations: {
          type: "array",
          minItems: 1,
          maxItems: 10,
          items: {
            type: "object",
            properties: {
              op: {
                type: "string",
                enum: ["update_concept", "add_concept", "remove_concept"],
              },
              concept_id: {
                type: "string",
                description:
                  "UUID konsep dari daftar konsep di konteks (untuk update/remove; bukan nomor urut posisi).",
              },
              after_concept_id: {
                type: "string",
                description:
                  "UUID konsep setelah mana konsep baru disisipkan (opsional; bukan nomor urut posisi).",
              },
              title: { type: "string" },
              objective: {
                type: "string",
                description: "Tujuan terukur konsep (opsional untuk update).",
              },
              why: { type: "string" },
              mastery_criteria: {
                type: "array",
                items: { type: "string" },
              },
            },
            required: ["op"],
          },
        },
      },
      required: ["summary", "operations"],
      additionalProperties: false,
    },
  },
  {
    name: "open_onboarding",
    description:
      "Buka halaman Onboarding dengan outcome/topik terisi untuk membuat roadmap baru. Panggil HANYA setelah pemilik menjawab 'buat roadmap baru' dan jumlah roadmap aktif masih di bawah 3. Jika sudah 3 roadmap aktif, jangan panggil tool ini; sampaikan pemilik harus menyelesaikan atau mengarsipkan salah satu roadmap dulu.",
    parameters: {
      type: "object",
      properties: {
        outcome: {
          type: "string",
          description:
            "Outcome/topik belajar baru yang ingin dibuat roadmap-nya (minimal 10 karakter).",
        },
      },
      required: ["outcome"],
      additionalProperties: false,
    },
  },
];

const searchArgsSchema = z
  .object({
    query: z.string().trim().min(1).max(300),
    max_results: z.number().int().min(1).max(5).optional(),
  })
  .strict();

const fetchArgsSchema = z
  .object({
    url: z.string().trim().min(4).max(2000),
  })
  .strict();

const openOnboardingArgsSchema = z
  .object({
    outcome: z.string().trim().min(10).max(1000),
  })
  .strict();

function parseArgs(raw: string): unknown {
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return null;
  }
}

function toolError(message: string): string {
  return JSON.stringify({ ok: false, error: message });
}

async function runSearchWeb(
  env: Pick<Env, "APP_SECRET" | "DB">,
  rawArgs: string,
  state: ChatToolState
): Promise<string> {
  if (state.searchCount >= MAX_SEARCH_PER_MESSAGE) {
    return toolError(
      `Batas search_web per pesan tercapai (maks ${MAX_SEARCH_PER_MESSAGE}). Gunakan hasil yang sudah ada.`
    );
  }
  const parsed = searchArgsSchema.safeParse(parseArgs(rawArgs));
  if (!parsed.success) {
    return toolError("Argumen search_web tidak valid: butuh query (string).");
  }
  state.searchCount += 1;
  const maxPages = Math.min(parsed.data.max_results ?? 3, 3);
  const result = await researchTopic(env.DB, env.APP_SECRET, {
    queries: [parsed.data.query],
    maxSearches: 1,
    maxPages,
  });
  if (!result.available) {
    return JSON.stringify({
      available: false,
      reason: result.reason ?? "error",
      note: "Riset web tidak tersedia (Tavily belum dikonfigurasi atau gagal). Katakan terus terang dan jangan mengarang sumber.",
    });
  }
  for (const source of result.sources) {
    if (state.sources.length >= MAX_CHAT_SOURCES) {
      break;
    }
    if (state.sources.some((item) => item.url === source.url)) {
      continue;
    }
    state.sources.push({
      ...source,
      quote: source.quote.slice(0, SEARCH_QUOTE_LIMIT),
    });
  }
  return JSON.stringify({
    available: true,
    queries: result.queries,
    sources: result.sources.map((source) => ({
      ...source,
      quote: source.quote.slice(0, SEARCH_QUOTE_LIMIT),
    })),
  });
}

async function runFetchPage(rawArgs: string): Promise<string> {
  const parsed = fetchArgsSchema.safeParse(parseArgs(rawArgs));
  if (!parsed.success) {
    return toolError("Argumen fetch_page tidak valid: butuh url.");
  }
  try {
    const page = await fetchPublicPage(parsed.data.url);
    return JSON.stringify({
      ok: true,
      url: parsed.data.url,
      finalUrl: page.finalUrl,
      text: page.text.slice(0, FETCH_TEXT_LIMIT),
    });
  } catch (error) {
    return toolError(
      error instanceof Error ? error.message : "Gagal mengambil halaman."
    );
  }
}

async function runProposeUpdate(
  env: Pick<Env, "APP_SECRET" | "DB">,
  rawArgs: string,
  state: ChatToolState
): Promise<string> {
  const parsed = proposeToolArgsSchema.safeParse(parseArgs(rawArgs));
  if (!parsed.success) {
    return toolError(
      "Argumen propose_roadmap_update tidak valid: butuh summary dan operations (update_concept/add_concept/remove_concept)."
    );
  }
  const roadmap = await getSelectedRoadmap(env.DB);
  if (!roadmap) {
    return toolError(
      "Belum ada roadmap aktif terpilih untuk diusulkan perubahannya."
    );
  }
  try {
    const proposal = await createProposal(env.DB, {
      roadmapId: roadmap.id,
      channel: "app",
      summary: parsed.data.summary,
      patch: { operations: parsed.data.operations },
    });
    state.proposalIds.push(proposal.id);
    return JSON.stringify({
      ok: true,
      proposal_id: proposal.id,
      roadmap_id: roadmap.id,
      status: "pending",
      message:
        "Usulan disimpan untuk roadmap terpilih dan menunggu persetujuan pemilik di halaman Roadmap.",
    });
  } catch (error) {
    if (error instanceof ProposalError) {
      const suffix =
        error.code === "concept_not_found" || error.code === "duplicate_title"
          ? " Gunakan UUID konsep dari daftar konsep di konteks (bukan nomor urut)."
          : "";
      return toolError(`${error.message}${suffix}`);
    }
    throw error;
  }
}

async function runOpenOnboarding(
  env: Pick<Env, "APP_SECRET" | "DB">,
  rawArgs: string,
  state: ChatToolState
): Promise<string> {
  const parsed = openOnboardingArgsSchema.safeParse(parseArgs(rawArgs));
  if (!parsed.success) {
    return toolError(
      "Argumen open_onboarding tidak valid: butuh outcome berupa teks minimal 10 karakter."
    );
  }
  if ((await countActiveRoadmaps(env.DB)) >= MAX_ACTIVE_ROADMAPS) {
    return toolError(
      "Slot roadmap aktif penuh (maks 3). Selesaikan atau arsipkan salah satu roadmap dulu; jangan buka Onboarding untuk roadmap baru."
    );
  }
  state.onboardingOutcome = parsed.data.outcome;
  return JSON.stringify({
    ok: true,
    action: "open_onboarding",
    outcome: state.onboardingOutcome,
    message:
      "Onboarding akan dibuka dengan outcome terisi. Pemilik tetap perlu menekan tombol Buat roadmap.",
  });
}

export function executeChatTool(
  env: Pick<Env, "APP_SECRET" | "DB">,
  name: string,
  rawArgs: string,
  state: ChatToolState
): Promise<string> {
  if (name === "search_web") {
    return runSearchWeb(env, rawArgs, state);
  }
  if (name === "fetch_page") {
    return runFetchPage(rawArgs);
  }
  if (name === "propose_roadmap_update") {
    return runProposeUpdate(env, rawArgs, state);
  }
  if (name === "open_onboarding") {
    return runOpenOnboarding(env, rawArgs, state);
  }
  return Promise.resolve(toolError(`Tool tidak dikenal: ${name}`));
}
