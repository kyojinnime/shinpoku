import type {
  ChatMessageDto,
  ChatStreamEvent,
  TutorChatContextDto,
} from "../../shared/chat";
import type { ConceptSourceDto } from "../../shared/roadmap";
import type { ChatMessage, ToolCall } from "../adapters";
import { allRows, firstRow, newId, nowIso, runQuery } from "../db";
import type { Env } from "../env";
import { validatePublicUrl } from "../lib/url-guard";
import { generateAI, streamAI } from "./ai";
import type { ChatToolState } from "./chat-tools";
import { CHAT_TOOLS, executeChatTool, MAX_CHAT_SOURCES } from "./chat-tools";
import { buildChatSystemPrompt } from "./prompts";
import { getSelectedRoadmapId, listActiveRoadmaps } from "./roadmap";

const HISTORY_LIMIT = 10;
const SUMMARY_TRIGGER = 20;
const MAX_TOOL_STEPS = 3;
const CHAT_MAX_TOKENS = 1500;
const CHAT_TEMPERATURE = 0.4;
const SUMMARY_MAX_CHARS = 2000;
const HISTORY_LIST_LIMIT = 100;

type ChatEnv = Pick<Env, "APP_SECRET" | "DB">;

interface HistoryRow {
  content: string;
  role: "user" | "assistant" | "system";
}

interface MessageRow {
  channel: "app" | "telegram";
  content: string;
  created_at: string;
  id: string;
  role: "user" | "assistant" | "system";
  sources: string;
}

function parseStoredSources(raw: string): ConceptSourceDto[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const sources: ConceptSourceDto[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) {
        continue;
      }
      const record = item as Record<string, unknown>;
      if (
        typeof record.url !== "string" ||
        typeof record.title !== "string" ||
        typeof record.publisher !== "string" ||
        typeof record.quote !== "string"
      ) {
        continue;
      }
      try {
        validatePublicUrl(record.url);
      } catch {
        continue;
      }
      sources.push({
        url: record.url,
        title: record.title,
        publisher: record.publisher,
        fetchedAt:
          typeof record.fetchedAt === "string" ? record.fetchedAt : null,
        quote: record.quote,
        kind: record.kind === "video" ? "video" : "article",
      });
    }
    return sources.slice(0, MAX_CHAT_SOURCES);
  } catch {
    return [];
  }
}

async function loadRecentHistory(db: D1Database): Promise<ChatMessage[]> {
  const rows = await allRows<HistoryRow>(
    db,
    "SELECT role, content FROM chat_messages WHERE role IN ('user', 'assistant') ORDER BY created_at DESC, rowid DESC LIMIT ?",
    HISTORY_LIMIT
  );
  return rows.reverse().map((row) => ({
    role: row.role === "assistant" ? "assistant" : "user",
    content: row.content,
  }));
}

async function readChatSettings(
  db: D1Database
): Promise<{ count: number; summary: string }> {
  const rows = await allRows<{ key: string; value: string }>(
    db,
    "SELECT key, value FROM settings WHERE key IN ('chat_summary', 'chat_summary_count')"
  );
  let summary = "";
  let count = 0;
  for (const row of rows) {
    if (row.key === "chat_summary") {
      summary = row.value;
    } else if (row.key === "chat_summary_count") {
      const parsed = Number.parseInt(row.value, 10);
      count = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    }
  }
  return { summary, count };
}

function buildSummaryRequest(
  existingSummary: string,
  rows: HistoryRow[]
): ChatMessage[] {
  const transcript = rows
    .map(
      (row) =>
        `${row.role === "assistant" ? "Coach" : "Pemilik"}: ${row.content}`
    )
    .join("\n")
    .slice(0, 12_000);
  const system =
    "Kamu meringkas riwayat percakapan belajar untuk konteks coach berikutnya. Tulis ringkasan padat dalam Bahasa Indonesia (maksimal 200 kata): tujuan belajar, topik yang dibahas, kesulitan, keputusan, dan hal yang perlu diingat. Jangan menambah fakta baru.";
  const user = [
    existingSummary.trim()
      ? `Ringkasan sebelumnya:\n${existingSummary.trim()}\n`
      : "",
    `Pesan baru yang perlu diringkas:\n${transcript}`,
  ]
    .filter(Boolean)
    .join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

/** Perbarui ringkasan bergulir bila sudah ≥20 pesan lama di luar 10 pesan terakhir. */
export async function maybeUpdateChatSummary(env: ChatEnv): Promise<boolean> {
  const { summary: existingSummary, count: summaryCount } =
    await readChatSettings(env.DB);
  const totalRow = await firstRow<{ total: number }>(
    env.DB,
    "SELECT COUNT(*) AS total FROM chat_messages WHERE role IN ('user', 'assistant')"
  );
  const total = Number(totalRow?.total ?? 0);
  const cutoff = total - HISTORY_LIMIT;
  if (cutoff - summaryCount < SUMMARY_TRIGGER) {
    return false;
  }
  const rows = await allRows<HistoryRow>(
    env.DB,
    "SELECT role, content FROM chat_messages WHERE role IN ('user', 'assistant') ORDER BY created_at ASC, rowid ASC LIMIT ?",
    cutoff
  );
  const newRows = rows.slice(summaryCount);
  if (newRows.length === 0) {
    return false;
  }
  const result = await generateAI(env, {
    purpose: "chat",
    messages: buildSummaryRequest(existingSummary, newRows),
    maxTokens: 500,
    temperature: 0.2,
  });
  const summary = result.text.trim().slice(0, SUMMARY_MAX_CHARS);
  if (!summary) {
    return false;
  }
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO settings (key, value, updated_at) VALUES ('chat_summary', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
    ).bind(summary, now),
    env.DB.prepare(
      "INSERT INTO settings (key, value, updated_at) VALUES ('chat_summary_count', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
    ).bind(String(cutoff), now),
  ]);
  return true;
}

async function runModelStep(
  env: ChatEnv,
  messages: ChatMessage[],
  allowTools: boolean,
  send: (event: ChatStreamEvent) => void
): Promise<{ text: string; toolCalls?: ToolCall[] }> {
  let text = "";
  let toolCalls: ToolCall[] | undefined;
  for await (const event of streamAI(env, {
    purpose: "chat",
    messages,
    maxTokens: CHAT_MAX_TOKENS,
    temperature: CHAT_TEMPERATURE,
    tools: allowTools ? CHAT_TOOLS : undefined,
  })) {
    if (event.type === "delta") {
      text += event.text;
      send({ type: "delta", text: event.text });
    } else {
      ({ toolCalls } = event.result);
    }
  }
  return { text, toolCalls };
}

async function executeToolCalls(
  env: ChatEnv,
  toolCalls: ToolCall[],
  assistantText: string,
  working: ChatMessage[],
  state: ChatToolState,
  send: (event: ChatStreamEvent) => void
): Promise<void> {
  working.push({ role: "assistant", content: assistantText, toolCalls });
  for (const call of toolCalls) {
    send({ type: "tool", name: call.name });
    // biome-ignore lint/performance/noAwaitInLoops: tool call dieksekusi berurutan agar batas per pesan dan urutan proposal konsisten
    const output = await executeChatTool(env, call.name, call.arguments, state);
    working.push({
      role: "tool",
      toolCallId: call.id,
      toolName: call.name,
      content: output,
    });
  }
}

export async function runChat(
  env: ChatEnv,
  message: string,
  send: (event: ChatStreamEvent) => void,
  tutorContext?: TutorChatContextDto | null
): Promise<void> {
  const now = nowIso();
  await runQuery(
    env.DB,
    "INSERT INTO chat_messages (id, channel, role, content, created_at) VALUES (?, 'app', 'user', ?, ?)",
    newId(),
    message,
    now
  );
  const [history, chatSettings, roadmaps, selectedRoadmapId] =
    await Promise.all([
      loadRecentHistory(env.DB),
      readChatSettings(env.DB),
      listActiveRoadmaps(env.DB),
      getSelectedRoadmapId(env.DB),
    ]);
  const working: ChatMessage[] = [
    {
      role: "system",
      content: buildChatSystemPrompt({
        roadmaps,
        selectedRoadmapId,
        summary: chatSettings.summary,
        tutorContext: tutorContext ?? null,
      }),
    },
    ...history,
  ];
  const state: ChatToolState = {
    searchCount: 0,
    proposalIds: [],
    sources: [],
    onboardingOutcome: null,
  };

  for (let step = 0; step <= MAX_TOOL_STEPS; step += 1) {
    const allowTools = step < MAX_TOOL_STEPS;
    // biome-ignore lint/performance/noAwaitInLoops: langkah tool harus berurutan karena hasil tool menjadi input panggilan model berikutnya
    const { text, toolCalls } = await runModelStep(
      env,
      working,
      allowTools,
      send
    );
    if (allowTools && toolCalls && toolCalls.length > 0) {
      await executeToolCalls(env, toolCalls, text, working, state, send);
      continue;
    }
    const assistantId = newId();
    await runQuery(
      env.DB,
      "INSERT INTO chat_messages (id, channel, role, content, sources, created_at) VALUES (?, 'app', 'assistant', ?, ?, ?)",
      assistantId,
      text.trim() || "(tidak ada jawaban)",
      JSON.stringify(state.sources),
      nowIso()
    );
    try {
      await maybeUpdateChatSummary(env);
    } catch {
      // Ringkasan bergulir opsional; kegagalan meringkas tidak boleh menggagalkan chat.
    }
    send({
      type: "done",
      messageId: assistantId,
      onboardingOutcome: state.onboardingOutcome,
      proposalIds: state.proposalIds,
      sources: state.sources,
    });
    return;
  }
}

export async function listChatMessages(
  db: D1Database,
  limit = HISTORY_LIST_LIMIT
): Promise<ChatMessageDto[]> {
  const rows = await allRows<MessageRow>(
    db,
    "SELECT id, channel, role, content, sources, created_at FROM chat_messages ORDER BY created_at DESC, rowid DESC LIMIT ?",
    limit
  );
  return rows.reverse().map((row) => ({
    id: row.id,
    channel: row.channel,
    role: row.role,
    content: row.content,
    createdAt: row.created_at,
    sources: parseStoredSources(row.sources),
  }));
}

export async function insertTelegramMessage(
  db: D1Database,
  input: { content: string; role: "user" | "assistant" }
): Promise<ChatMessageDto> {
  const id = newId();
  const createdAt = nowIso();
  await runQuery(
    db,
    "INSERT INTO chat_messages (id, channel, role, content, created_at) VALUES (?, 'telegram', ?, ?, ?)",
    id,
    input.role,
    input.content,
    createdAt
  );
  return {
    id,
    channel: "telegram",
    role: input.role,
    content: input.content,
    createdAt,
    sources: [],
  };
}
