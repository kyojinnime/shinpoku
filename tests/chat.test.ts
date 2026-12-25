import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatStreamEvent, RoadmapProposalDto } from "../src/shared/chat";
import type { ConceptStatus, RoadmapDto } from "../src/shared/roadmap";
import { encryptSecret } from "../src/worker/lib/crypto";
import { resetDatabase } from "./reset-db";

const API = "http://example.com/api";

beforeEach(resetDatabase);

afterEach(() => {
  vi.restoreAllMocks();
});

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function sseResponse(body: string): Response {
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

function sseText(text: string, tokensIn = 30, tokensOut = 5): string {
  const half = Math.ceil(text.length / 2);
  const first = text.slice(0, half);
  const second = text.slice(half);
  const lines: string[] = [];
  if (first) {
    lines.push(
      `data: ${JSON.stringify({ choices: [{ delta: { content: first } }] })}\n\n`
    );
  }
  if (second) {
    lines.push(
      `data: ${JSON.stringify({ choices: [{ delta: { content: second } }] })}\n\n`
    );
  }
  lines.push(
    `data: ${JSON.stringify({
      choices: [],
      usage: { prompt_tokens: tokensIn, completion_tokens: tokensOut },
    })}\n\n`
  );
  lines.push("data: [DONE]\n\n");
  return lines.join("");
}

function sseToolCall(
  id: string,
  name: string,
  args: Record<string, unknown>,
  tokensIn = 40,
  tokensOut = 10
): string {
  const argsText = JSON.stringify(args);
  const half = Math.ceil(argsText.length / 2);
  const firstArgs = argsText.slice(0, half);
  const secondArgs = argsText.slice(half);
  const lines = [
    `data: ${JSON.stringify({
      choices: [
        {
          delta: {
            tool_calls: [
              {
                index: 0,
                id,
                type: "function",
                function: { name, arguments: firstArgs },
              },
            ],
          },
        },
      ],
    })}\n\n`,
  ];
  if (secondArgs) {
    lines.push(
      `data: ${JSON.stringify({
        choices: [
          {
            delta: {
              tool_calls: [{ index: 0, function: { arguments: secondArgs } }],
            },
          },
        ],
      })}\n\n`
    );
  }
  lines.push(
    `data: ${JSON.stringify({
      choices: [],
      usage: { prompt_tokens: tokensIn, completion_tokens: tokensOut },
    })}\n\n`,
    "data: [DONE]\n\n"
  );
  return lines.join("");
}

function chatCompletionJson(text: string): Response {
  return jsonResponse({
    choices: [{ message: { content: text } }],
    usage: { prompt_tokens: 200, completion_tokens: 50 },
  });
}

interface CapturedCall {
  body: Record<string, unknown>;
  url: string;
}

function resolveUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

function mockAiQueues(
  streamQueue: string[],
  jsonQueue: string[] = []
): CapturedCall[] {
  const calls: CapturedCall[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const url = resolveUrl(input);
    if (!url.startsWith("https://opencode.ai/")) {
      throw new Error(`fetch tak terduga: ${url}`);
    }
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    calls.push({ url, body });
    if (body.stream) {
      const next = streamQueue.shift();
      if (next === undefined) {
        throw new Error("Tidak ada respons stream mock tersisa");
      }
      return Promise.resolve(sseResponse(next));
    }
    const nextJson = jsonQueue.shift();
    if (nextJson === undefined) {
      throw new Error("Tidak ada respons JSON mock tersisa");
    }
    return Promise.resolve(chatCompletionJson(nextJson));
  });
  return calls;
}

async function createProvider(): Promise<void> {
  const res = await SELF.fetch(`${API}/providers`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "OpenCode Go",
      protocol: "openai",
      baseUrl: "https://opencode.ai/inference/go/openai/v1",
      model: "deepseek-v4.1-flash",
      apiKey: "sk-test-key",
      priceIn: 1,
      priceOut: 2,
    }),
  });
  expect(res.status).toBe(201);
}

async function configureTavily(): Promise<void> {
  const encrypted = await encryptSecret("tvly-test-key", env.APP_SECRET);
  await env.DB.prepare(
    "INSERT INTO settings (key, value, updated_at) VALUES ('tavily_key_enc', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  )
    .bind(encrypted, new Date().toISOString())
    .run();
}

interface SeededRoadmap {
  conceptIds: string[];
  goalId: string;
  roadmapId: string;
}

async function seedRoadmap(
  statuses: ConceptStatus[] = ["available", "locked"],
  titles: string[] = ["Konsep Satu", "Konsep Dua"],
  options: { createdAt?: string; title?: string } = {}
): Promise<SeededRoadmap> {
  const goalId = crypto.randomUUID();
  const roadmapId = crypto.randomUUID();
  const now = options.createdAt ?? new Date().toISOString();
  const conceptIds = statuses.map(() => crypto.randomUUID());
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      "INSERT INTO goals (id, title, outcome, level, minutes_per_day, days_per_week, status, created_at, updated_at) VALUES (?, ?, 'Menguasai konsep uji', 'pemula', 20, 5, 'active', ?, ?)"
    ).bind(goalId, options.title ?? "Goal Uji", now, now),
    env.DB.prepare(
      "INSERT INTO roadmaps (id, goal_id, version, status, summary, approved_at, created_at) VALUES (?, ?, 1, 'active', 'Ringkasan roadmap uji.', ?, ?)"
    ).bind(roadmapId, goalId, now, now),
  ];
  for (const [index, conceptId] of conceptIds.entries()) {
    statements.push(
      env.DB.prepare(
        "INSERT INTO concepts (id, roadmap_id, title, why, mastery_criteria, position, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(
        conceptId,
        roadmapId,
        titles[index] ?? `Konsep ${index + 1}`,
        `Alasan konsep ${index + 1} penting.`,
        JSON.stringify(["Kriteria satu", "Kriteria dua"]),
        index + 1,
        statuses[index] ?? "locked",
        now
      )
    );
    if (index > 0) {
      const previous = conceptIds[index - 1];
      if (previous) {
        statements.push(
          env.DB.prepare(
            "INSERT INTO concept_prerequisites (concept_id, prerequisite_id) VALUES (?, ?)"
          ).bind(conceptId, previous)
        );
      }
    }
  }
  await env.DB.batch(statements);
  return { goalId, roadmapId, conceptIds };
}

async function seedChatHistory(count: number): Promise<void> {
  const base = Date.now() - 1_000_000;
  const statements: D1PreparedStatement[] = [];
  for (let index = 1; index <= count; index += 1) {
    const createdAt = new Date(base + index * 1000).toISOString();
    const role = index % 2 === 0 ? "assistant" : "user";
    statements.push(
      env.DB.prepare(
        "INSERT INTO chat_messages (id, channel, role, content, created_at) VALUES (?, 'app', ?, ?, ?)"
      ).bind(crypto.randomUUID(), role, `pesan-${index}`, createdAt)
    );
  }
  await env.DB.batch(statements);
}

function chatPost(message: string): Promise<Response> {
  return SELF.fetch(`${API}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message }),
  });
}

function parseSse(raw: string): ChatStreamEvent[] {
  const events: ChatStreamEvent[] = [];
  for (const block of raw.split("\n\n")) {
    const line = block.trim();
    if (!line.startsWith("data: ")) {
      continue;
    }
    events.push(JSON.parse(line.slice(6)) as ChatStreamEvent);
  }
  return events;
}

function deltasText(events: ChatStreamEvent[]): string {
  return events
    .filter(
      (event): event is Extract<ChatStreamEvent, { type: "delta" }> =>
        event.type === "delta"
    )
    .map((event) => event.text)
    .join("");
}

function setSetting(key: string, value: string) {
  return env.DB.prepare(
    "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  )
    .bind(key, value, new Date().toISOString())
    .run();
}

async function insertProposal(
  roadmapId: string,
  patch: unknown,
  summary = "Usulan uji"
): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO roadmap_proposals (id, roadmap_id, channel, patch, summary, status, created_at) VALUES (?, ?, 'app', ?, ?, 'pending', ?)"
  )
    .bind(
      id,
      roadmapId,
      JSON.stringify(patch),
      summary,
      new Date().toISOString()
    )
    .run();
  return id;
}

describe("POST /api/chat dasar", () => {
  it("menolak pesan kosong dan GET messages awal kosong", async () => {
    const empty = await chatPost("   ");
    expect(empty.status).toBe(400);
    expect(
      ((await empty.json()) as { error: { code: string } }).error.code
    ).toBe("validation_error");

    const messages = await SELF.fetch(`${API}/chat/messages`);
    expect(messages.status).toBe(200);
    expect(await messages.json()).toEqual({ messages: [] });
  });

  it("stream SSE menjawab, menyimpan pesan, mencatat usage, dan konteks hanya sistem + ringkasan + 10 pesan terakhir", async () => {
    await createProvider();
    const seeded = await seedRoadmap();
    if (!seeded.conceptIds[0]) {
      expect.unreachable();
      return;
    }
    await setSetting("chat_summary", "Ringkasan lama percakapan.");
    await seedChatHistory(14);
    const calls = mockAiQueues([sseText("Halo dari coach")]);

    const res = await chatPost("Halo coach");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const events = parseSse(await res.text());
    expect(deltasText(events)).toBe("Halo dari coach");
    const done = events.at(-1);
    expect(done).toMatchObject({ type: "done", proposalIds: [] });

    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call.body.stream).toBe(true);
    const requestMessages = call.body.messages as Array<{
      role: string;
      content: string;
    }>;
    expect(requestMessages).toHaveLength(11);
    expect(requestMessages[0]?.role).toBe("system");
    expect(requestMessages[0]?.content).toContain("coach belajar Shinpoku");
    expect(requestMessages[0]?.content).toContain("WAJIB memanggil search_web");
    expect(requestMessages[0]?.content).toContain(
      "tidak perlu memanggil search_web"
    );
    expect(requestMessages[0]?.content).toContain("Ringkasan lama percakapan.");
    expect(requestMessages[0]?.content).toContain("Goal Uji");
    expect(requestMessages[0]?.content).toContain("Konsep Satu");
    expect(requestMessages[0]?.content).toContain(
      `1. [available] Konsep Satu (id: ${seeded.conceptIds[0]})`
    );
    expect(requestMessages[0]?.content).toContain("BUKAN nomor urut/posisi");
    const historyTexts = requestMessages
      .slice(1)
      .map((message) => message.content);
    expect(historyTexts).not.toContain("pesan-1");
    expect(historyTexts).not.toContain("pesan-5");
    expect(historyTexts).toContain("pesan-6");
    expect(historyTexts.at(-1)).toBe("Halo coach");
    const tools = call.body.tools as Array<{ function: { name: string } }>;
    expect(tools.map((tool) => tool.function.name)).toEqual([
      "search_web",
      "fetch_page",
      "propose_roadmap_update",
      "open_onboarding",
    ]);

    const rows = await env.DB.prepare(
      "SELECT channel, role, content FROM chat_messages ORDER BY created_at ASC, rowid ASC"
    ).all<{ channel: string; role: string; content: string }>();
    expect(rows.results).toHaveLength(16);
    expect(rows.results.at(-2)).toEqual({
      channel: "app",
      role: "user",
      content: "Halo coach",
    });
    expect(rows.results.at(-1)).toEqual({
      channel: "app",
      role: "assistant",
      content: "Halo dari coach",
    });

    const usage = await env.DB.prepare(
      "SELECT purpose, model, tokens_in, tokens_out, cost_micros, estimated FROM usage_records"
    ).first<Record<string, unknown>>();
    expect(usage).toEqual({
      purpose: "chat",
      model: "deepseek-v4.1-flash",
      tokens_in: 30,
      tokens_out: 5,
      cost_micros: 40, // 30 * 1 + 5 * 2
      estimated: 0,
    });

    const list = await SELF.fetch(`${API}/chat/messages`);
    const listBody = (await list.json()) as {
      messages: Array<{ role: string; content: string; channel: string }>;
    };
    expect(listBody.messages).toHaveLength(16);
    expect(listBody.messages.at(-1)?.content).toBe("Halo dari coach");
  });

  it("menyisipkan konteks tutor ke system prompt tanpa menyimpannya sebagai pesan", async () => {
    await createProvider();
    await seedRoadmap();
    const calls = mockAiQueues([sseText("Penjelasan tutor kontekstual.")]);

    const res = await SELF.fetch(`${API}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Kenapa jawaban saya kurang?",
        context: {
          conceptTitle: "Konsep Satu",
          lessonSummary: "Ringkasan lesson tentang input dan output.",
          prompt: "Jelaskan Konsep Satu dengan kata sendiri.",
          answer: "Jawaban pemilik yang masih goyah.",
          feedback: "Contoh belum spesifik.",
        },
      }),
    });
    expect(res.status).toBe(200);
    expect(deltasText(parseSse(await res.text()))).toBe(
      "Penjelasan tutor kontekstual."
    );
    expect(calls).toHaveLength(1);
    const [call] = calls;
    const requestMessages = (call?.body.messages ?? []) as Array<{
      role: string;
      content: string;
    }>;
    const [system] = requestMessages;
    expect(system?.role).toBe("system");
    expect(system?.content).toContain("Konsep Satu");
    expect(system?.content).toContain(
      "Ringkasan lesson tentang input dan output."
    );
    expect(system?.content).toContain("Jawaban pemilik yang masih goyah.");
    expect(system?.content).toContain("Contoh belum spesifik.");
    expect(system?.content).toContain("tidak mengubah status mastery");

    const rows = await env.DB.prepare(
      "SELECT role, content FROM chat_messages ORDER BY rowid ASC"
    ).all<{ role: string; content: string }>();
    expect(rows.results).toEqual([
      { role: "user", content: "Kenapa jawaban saya kurang?" },
      { role: "assistant", content: "Penjelasan tutor kontekstual." },
    ]);

    const invalid = await SELF.fetch(`${API}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Halo",
        context: { conceptTitle: "Konsep Satu" },
      }),
    });
    expect(invalid.status).toBe(400);
  });
});

describe("tool calling di chat", () => {
  it("search_web tanpa Tavily mengembalikan available:false dan AI menjawab jujur", async () => {
    await createProvider();
    await seedRoadmap();
    const calls = mockAiQueues([
      sseToolCall("call_s", "search_web", { query: "typescript generics" }),
      sseText(
        "Riset web sedang tidak aktif, jadi saya jawab dari pengetahuan saya."
      ),
    ]);

    const res = await chatPost("Cari info terbaru tentang generics");
    const events = parseSse(await res.text());
    expect(
      events.some(
        (event) => event.type === "tool" && event.name === "search_web"
      )
    ).toBe(true);
    expect(deltasText(events)).toContain("Riset web sedang tidak aktif");
    expect(calls).toHaveLength(2);

    const secondMessages = calls[1]?.body.messages as Array<{
      role: string;
      content: string;
      toolCallId?: string;
      toolCalls?: unknown[];
    }>;
    expect(secondMessages).toHaveLength(4);
    const assistantMessage = secondMessages[2] as unknown as {
      content: string;
      role: string;
      tool_calls: Array<{
        function: { arguments: string; name: string };
        id: string;
      }>;
    };
    expect(assistantMessage.role).toBe("assistant");
    expect(assistantMessage.tool_calls).toEqual([
      {
        id: "call_s",
        type: "function",
        function: {
          name: "search_web",
          arguments: '{"query":"typescript generics"}',
        },
      },
    ]);
    expect(secondMessages[3]).toMatchObject({
      role: "tool",
      tool_call_id: "call_s",
    });
    const doneEvent = events.find((event) => event.type === "done") as
      | { sources?: unknown[] }
      | undefined;
    expect(doneEvent?.sources).toEqual([]);
    const toolOutput = JSON.parse(secondMessages[3]?.content ?? "{}") as Record<
      string,
      unknown
    >;
    expect(toolOutput).toMatchObject({
      available: false,
      reason: "not_configured",
    });

    const usageCount = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM usage_records WHERE purpose = 'chat'"
    ).first<{ total: number }>();
    expect(usageCount?.total).toBe(2);
  });

  it("propose_roadmap_update menolak ID berupa nomor urut dan tidak menyimpan proposal", async () => {
    await createProvider();
    const seeded = await seedRoadmap();
    const calls = mockAiQueues([
      sseToolCall("call_bad", "propose_roadmap_update", {
        summary: "Tambah konsep setelah konsep 1",
        operations: [
          {
            op: "add_concept",
            after_concept_id: "1",
            title: "Konsep Baru",
            objective: "Menerapkan konsep baru pada contoh nyata.",
            why: "Konsep baru dibutuhkan setelah konsep pertama.",
            mastery_criteria: ["Menjelaskan konsep baru dengan benar."],
          },
        ],
      }),
      sseText("Maaf, ID konsep harus memakai UUID dari konteks."),
    ]);

    const res = await chatPost("Tambah konsep setelah konsep nomor 1");
    const events = parseSse(await res.text());
    expect(res.status).toBe(200);
    expect(deltasText(events)).toBe(
      "Maaf, ID konsep harus memakai UUID dari konteks."
    );
    const done = events.find(
      (event): event is Extract<ChatStreamEvent, { type: "done" }> =>
        event.type === "done"
    );
    expect(done?.proposalIds).toEqual([]);
    expect(calls).toHaveLength(2);

    const secondMessages = calls[1]?.body.messages as Array<{
      role: string;
      content: string;
    }>;
    const toolMessage = secondMessages.find(
      (message) => message.role === "tool"
    );
    const toolOutput = JSON.parse(toolMessage?.content ?? "{}") as Record<
      string,
      unknown
    >;
    expect(toolOutput.ok).toBe(false);
    expect(String(toolOutput.error)).toContain("UUID konsep");

    const proposals = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM roadmap_proposals"
    ).first<{ total: number }>();
    expect(proposals?.total).toBe(0);
    const roadmap = (await (await SELF.fetch(`${API}/roadmap`)).json()) as {
      roadmap: RoadmapDto;
    };
    expect(roadmap.roadmap.version).toBe(1);
    expect(roadmap.roadmap.concepts.map((concept) => concept.id)).toEqual(
      seeded.conceptIds
    );
  });

  it("propose_roadmap_update menyimpan proposal pending; approve mengubah roadmap & menaikkan versi; reject tidak mengubah", async () => {
    await createProvider();
    const seeded = await seedRoadmap();
    const [c1] = seeded.conceptIds;
    if (!c1) {
      expect.unreachable();
      return;
    }
    const calls = mockAiQueues([
      sseToolCall("call_p", "propose_roadmap_update", {
        summary: "Perjelas judul konsep satu",
        operations: [
          {
            op: "update_concept",
            concept_id: c1,
            title: "Konsep Satu (Revisi)",
          },
        ],
      }),
      sseText(
        "Saya sudah mengusulkan perubahan; menunggu persetujuanmu di halaman Roadmap."
      ),
    ]);

    const res = await chatPost("Tolong perjelas judul konsep pertama");
    const events = parseSse(await res.text());
    const done = events.find(
      (event): event is Extract<ChatStreamEvent, { type: "done" }> =>
        event.type === "done"
    );
    expect(done?.proposalIds).toHaveLength(1);
    const [proposalId] = done?.proposalIds ?? [];
    if (!proposalId) {
      expect.unreachable();
      return;
    }
    expect(calls).toHaveLength(2);

    const pendingList = await SELF.fetch(`${API}/roadmap/proposals`);
    const pendingBody = (await pendingList.json()) as {
      proposals: RoadmapProposalDto[];
    };
    expect(pendingBody.proposals).toHaveLength(1);
    expect(pendingBody.proposals[0]).toMatchObject({
      id: proposalId,
      status: "pending",
      summary: "Perjelas judul konsep satu",
      patch: {
        operations: [
          {
            op: "update_concept",
            concept_id: c1,
            title: "Konsep Satu (Revisi)",
          },
        ],
      },
    });

    const before = (await (await SELF.fetch(`${API}/roadmap`)).json()) as {
      roadmap: RoadmapDto;
    };
    expect(before.roadmap.version).toBe(1);
    expect(before.roadmap.concepts[0]?.title).toBe("Konsep Satu");

    const approve = await SELF.fetch(
      `${API}/roadmap/proposals/${proposalId}/approve`,
      { method: "POST" }
    );
    expect(approve.status).toBe(200);
    const approved = (await approve.json()) as {
      proposal: RoadmapProposalDto;
      roadmap: RoadmapDto;
    };
    expect(approved.proposal.status).toBe("approved");
    expect(approved.proposal.resolvedAt).not.toBeNull();
    expect(approved.roadmap.version).toBe(2);
    expect(approved.roadmap.concepts[0]?.title).toBe("Konsep Satu (Revisi)");

    const after = (await (await SELF.fetch(`${API}/roadmap`)).json()) as {
      roadmap: RoadmapDto;
    };
    expect(after.roadmap.version).toBe(2);
    expect(after.roadmap.concepts[0]?.title).toBe("Konsep Satu (Revisi)");

    const approveAgain = await SELF.fetch(
      `${API}/roadmap/proposals/${proposalId}/approve`,
      { method: "POST" }
    );
    expect(approveAgain.status).toBe(409);
    expect(
      ((await approveAgain.json()) as { error: { code: string } }).error.code
    ).toBe("already_resolved");

    const rejectId = await insertProposal(seeded.roadmapId, {
      operations: [
        {
          op: "update_concept",
          concept_id: c1,
          why: "Alasan baru yang lebih jelas.",
        },
      ],
    });
    const reject = await SELF.fetch(
      `${API}/roadmap/proposals/${rejectId}/reject`,
      { method: "POST" }
    );
    expect(reject.status).toBe(200);
    const rejected = (await reject.json()) as { proposal: RoadmapProposalDto };
    expect(rejected.proposal.status).toBe("rejected");
    const roadmapAfterReject = (await (
      await SELF.fetch(`${API}/roadmap`)
    ).json()) as { roadmap: RoadmapDto };
    expect(roadmapAfterReject.roadmap.version).toBe(2);
    expect(roadmapAfterReject.roadmap.concepts[0]?.why).toBe(
      "Alasan konsep 1 penting."
    );

    const missing = await SELF.fetch(
      `${API}/roadmap/proposals/tidak-ada/reject`,
      {
        method: "POST",
      }
    );
    expect(missing.status).toBe(404);
  });

  it("menyimpan sumber search_web di pesan jawaban, tidak dari teks AI, dan muncul di riwayat", async () => {
    await createProvider();
    await seedRoadmap();
    await configureTavily();
    const urlA = "https://developer.mozilla.org/docs/Generics";
    const urlB = "https://www.typescriptlang.org/docs/handbook/2/generics.html";
    const streamQueue = [
      sseToolCall("call_s", "search_web", { query: "typescript generics" }),
      sseText(
        "Penjelasan tutor menyebut https://karangan.example/palsu yang tidak boleh jadi sumber."
      ),
    ];
    const aiCalls: Record<string, unknown>[] = [];
    let tavilyCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = resolveUrl(input);
      if (url.startsWith("https://opencode.ai/")) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        aiCalls.push(body);
        if (body.stream) {
          const next = streamQueue.shift();
          if (next === undefined) {
            throw new Error("Tidak ada respons stream mock tersisa");
          }
          return Promise.resolve(sseResponse(next));
        }
        throw new Error("Panggilan AI non-stream tak terduga");
      }
      if (url === "https://api.tavily.com/search") {
        tavilyCalls += 1;
        return Promise.resolve(
          jsonResponse({
            results: [
              {
                title: "MDN Generics",
                url: urlA,
                content: "MDN snippet",
                score: 0.9,
              },
              {
                title: "TS Generics",
                url: urlB,
                content: "TS snippet",
                score: 0.8,
              },
              {
                title: "MDN Duplikat",
                url: urlA,
                content: "MDN snippet duplikat",
                score: 0.5,
              },
            ],
          })
        );
      }
      if (url === urlA || url === urlB) {
        return Promise.resolve(
          new Response(`<html><body><p>Isi ${url}</p></body></html>`, {
            status: 200,
            headers: { "content-type": "text/html" },
          })
        );
      }
      throw new Error(`fetch tak terduga: ${url}`);
    });

    const res = await chatPost("Jelaskan generics TypeScript");
    expect(res.status).toBe(200);
    const events = parseSse(await res.text());
    const done = events.find(
      (event): event is Extract<ChatStreamEvent, { type: "done" }> =>
        event.type === "done"
    );
    const doneSources = (
      done as { sources?: Array<{ url: string }> } | undefined
    )?.sources;
    expect(doneSources?.map((source) => source.url)).toEqual([urlA, urlB]);
    expect(aiCalls).toHaveLength(2);
    expect(tavilyCalls).toBe(1);
    const firstMessages = aiCalls[0]?.messages as Array<{ content: string }>;
    expect(firstMessages[0]?.content).toContain("WAJIB memanggil search_web");

    const rows = await env.DB.prepare(
      "SELECT role, content, sources FROM chat_messages ORDER BY rowid ASC"
    ).all<{ role: string; content: string; sources: string }>();
    expect(rows.results).toHaveLength(2);
    expect(rows.results[0]).toMatchObject({ role: "user", sources: "[]" });
    expect(rows.results[1]?.role).toBe("assistant");
    const storedSources = JSON.parse(
      rows.results[1]?.sources ?? "[]"
    ) as Array<{
      kind: string;
      quote: string;
      title: string;
      url: string;
    }>;
    expect(storedSources.map((source) => source.url)).toEqual([urlA, urlB]);
    expect(storedSources[0]).toMatchObject({
      kind: "article",
      title: "MDN Generics",
    });
    expect(storedSources[0]?.quote).toContain("Isi");
    expect(
      storedSources.some((source) => source.url.includes("karangan"))
    ).toBe(false);

    const list = await SELF.fetch(`${API}/chat/messages`);
    const listBody = (await list.json()) as {
      messages: Array<{
        content: string;
        role: string;
        sources: Array<{ url: string; kind: string }>;
      }>;
    };
    const assistant = listBody.messages.find(
      (message) => message.role === "assistant"
    );
    expect(assistant?.sources.map((source) => source.url)).toEqual([
      urlA,
      urlB,
    ]);
    expect(assistant?.sources[0]?.kind).toBe("article");
  });

  it("mendedupe dan membatasi jumlah sumber chat lintas panggilan search_web", async () => {
    await createProvider();
    await seedRoadmap();
    await configureTavily();
    const makeUrl = (name: string) => `https://docs.example.org/${name}`;
    const urls = ["a", "b", "c", "d", "e", "f"].map(makeUrl);
    const streamQueue = [
      sseToolCall("call_1", "search_web", { query: "satu" }),
      sseToolCall("call_2", "search_web", { query: "dua" }),
      sseText("Jawaban akhir dengan lima sumber unik."),
    ];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = resolveUrl(input);
      if (url.startsWith("https://opencode.ai/")) {
        const next = streamQueue.shift();
        if (next === undefined) {
          throw new Error("Tidak ada respons stream mock tersisa");
        }
        return Promise.resolve(sseResponse(next));
      }
      if (url === "https://api.tavily.com/search") {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const query = String(body.query);
        const group = query === "satu" ? urls.slice(0, 3) : urls.slice(3);
        return Promise.resolve(
          jsonResponse({
            results: group.flatMap((sourceUrl, index) => [
              {
                title: `Docs ${sourceUrl.split("/").at(-1)}`,
                url: sourceUrl,
                content: `Snippet ${index}`,
                score: 0.9 - index * 0.1,
              },
              {
                title: `Duplikat ${sourceUrl.split("/").at(-1)}`,
                url: sourceUrl,
                content: `Snippet duplikat ${index}`,
                score: 0.4,
              },
            ]),
          })
        );
      }
      if (url.startsWith("https://docs.example.org/")) {
        return Promise.resolve(
          new Response(`<html><body><p>Isi ${url}</p></body></html>`, {
            status: 200,
            headers: { "content-type": "text/html" },
          })
        );
      }
      throw new Error(`fetch tak terduga: ${url}`);
    });

    const res = await chatPost("Jelaskan enam hal teknis");
    expect(res.status).toBe(200);
    const events = parseSse(await res.text());
    const done = events.find(
      (event): event is Extract<ChatStreamEvent, { type: "done" }> =>
        event.type === "done"
    );
    const doneSources = (
      done as { sources?: Array<{ url: string }> } | undefined
    )?.sources;
    expect(doneSources).toHaveLength(5);
    expect(new Set(doneSources?.map((source) => source.url)).size).toBe(5);
    const stored = await env.DB.prepare(
      "SELECT sources FROM chat_messages WHERE role = 'assistant'"
    ).first<{ sources: string }>();
    const storedSources = JSON.parse(stored?.sources ?? "[]") as Array<{
      url: string;
    }>;
    expect(storedSources).toHaveLength(5);
    expect(new Set(storedSources.map((source) => source.url)).size).toBe(5);
  });

  it("tool loop berhenti di 3 langkah tool, lalu panggilan terakhir tanpa tools; search_web dibatasi 2/pesan", async () => {
    await createProvider();
    const calls = mockAiQueues([
      sseToolCall("call_1", "search_web", { query: "satu" }),
      sseToolCall("call_2", "search_web", { query: "dua" }),
      sseToolCall("call_3", "search_web", { query: "tiga" }),
      sseText("Jawaban akhir berdasarkan hasil yang ada."),
    ]);

    const res = await chatPost("Butuh riset tiga hal");
    const events = parseSse(await res.text());
    expect(deltasText(events)).toBe(
      "Jawaban akhir berdasarkan hasil yang ada."
    );
    expect(calls).toHaveLength(4);
    expect(calls[0]?.body.tools).toBeDefined();
    expect(calls[1]?.body.tools).toBeDefined();
    expect(calls[2]?.body.tools).toBeDefined();
    expect(calls[3]?.body.tools).toBeUndefined();

    const lastMessages = calls[3]?.body.messages as Array<{
      role: string;
      content: string;
    }>;
    const toolMessages = lastMessages.filter(
      (message) => message.role === "tool"
    );
    expect(toolMessages).toHaveLength(3);
    expect(toolMessages[2]?.content).toContain(
      "Batas search_web per pesan tercapai"
    );

    const usageCount = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM usage_records WHERE purpose = 'chat'"
    ).first<{ total: number }>();
    expect(usageCount?.total).toBe(4);
  });
});

describe("proposal roadmap: add/remove & validasi", () => {
  it("add_concept menyisipkan konsep dengan prasyarat & status benar; remove_concept merapikan posisi", async () => {
    const seeded = await seedRoadmap(["mastered", "available"]);
    const [c1, c2] = seeded.conceptIds;
    if (!(c1 && c2)) {
      expect.unreachable();
      return;
    }
    const addId = await insertProposal(seeded.roadmapId, {
      operations: [
        {
          op: "add_concept",
          after_concept_id: c1,
          title: "Konsep Baru",
          why: "Menjembatani konsep satu dan dua.",
          mastery_criteria: ["Menjelaskan konsep baru"],
        },
      ],
    });
    const addRes = await SELF.fetch(
      `${API}/roadmap/proposals/${addId}/approve`,
      { method: "POST" }
    );
    expect(addRes.status).toBe(200);
    const added = (await addRes.json()) as { roadmap: RoadmapDto };
    expect(added.roadmap.version).toBe(2);
    expect(added.roadmap.concepts.map((concept) => concept.title)).toEqual([
      "Konsep Satu",
      "Konsep Baru",
      "Konsep Dua",
    ]);
    expect(added.roadmap.concepts.map((concept) => concept.position)).toEqual([
      1, 2, 3,
    ]);
    const [, newConcept] = added.roadmap.concepts;
    expect(newConcept?.status).toBe("available");
    expect(newConcept?.prerequisites.map((item) => item.id)).toEqual([c1]);
    const [, , thirdConcept] = added.roadmap.concepts;
    expect(thirdConcept?.id).toBe(c2);

    const removeId = await insertProposal(seeded.roadmapId, {
      operations: [{ op: "remove_concept", concept_id: c1 }],
    });
    const removeRes = await SELF.fetch(
      `${API}/roadmap/proposals/${removeId}/approve`,
      { method: "POST" }
    );
    expect(removeRes.status).toBe(200);
    const removed = (await removeRes.json()) as { roadmap: RoadmapDto };
    expect(removed.roadmap.version).toBe(3);
    expect(removed.roadmap.concepts.map((concept) => concept.title)).toEqual([
      "Konsep Baru",
      "Konsep Dua",
    ]);
    expect(removed.roadmap.concepts.map((concept) => concept.position)).toEqual(
      [1, 2]
    );
    const prereqCount = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM concept_prerequisites WHERE prerequisite_id = ? OR concept_id = ?"
    )
      .bind(c1, c1)
      .first<{ total: number }>();
    expect(prereqCount?.total).toBe(0);
  });

  it("menolak patch tidak valid (konsep tidak ada, update kosong, judul duplikat, roadmap kosong) tanpa mengubah versi", async () => {
    const seeded = await seedRoadmap();
    const [c1] = seeded.conceptIds;
    if (!c1) {
      expect.unreachable();
      return;
    }
    const cases: Array<{ expected: string; patch: unknown }> = [
      {
        expected: "concept_not_found",
        patch: {
          operations: [
            { op: "update_concept", concept_id: "tidak-ada", title: "X Y" },
          ],
        },
      },
      {
        expected: "empty_update",
        patch: { operations: [{ op: "update_concept", concept_id: c1 }] },
      },
      {
        expected: "duplicate_title",
        patch: {
          operations: [
            { op: "update_concept", concept_id: c1, title: "Konsep Dua" },
          ],
        },
      },
      {
        expected: "empty_roadmap",
        patch: {
          operations: [
            { op: "remove_concept", concept_id: c1 },
            { op: "remove_concept", concept_id: seeded.conceptIds[1] },
          ],
        },
      },
    ];
    for (const item of cases) {
      // biome-ignore lint/performance/noAwaitInLoops: tiap kasus butuh id proposal baru sebelum approve berikutnya
      const id = await insertProposal(seeded.roadmapId, item.patch);
      const res = await SELF.fetch(`${API}/roadmap/proposals/${id}/approve`, {
        method: "POST",
      });
      expect(res.status, item.expected).toBe(400);
      expect(
        ((await res.json()) as { error: { code: string } }).error.code,
        item.expected
      ).toBe(item.expected);
    }
    const roadmap = (await (await SELF.fetch(`${API}/roadmap`)).json()) as {
      roadmap: RoadmapDto;
    };
    expect(roadmap.roadmap.version).toBe(1);
    expect(roadmap.roadmap.concepts).toHaveLength(2);
  });
});

describe("ringkasan bergulir", () => {
  it("meringkas pesan lama (di luar 10 terakhir) setelah ≥20 pesan dan menyimpannya di settings", async () => {
    await createProvider();
    await seedChatHistory(35);
    const calls = mockAiQueues(
      [sseText("Jawaban terbaru dari coach.")],
      ["Ringkasan baru dari AI."]
    );

    const res = await chatPost("Pertanyaan terbaru");
    const events = parseSse(await res.text());
    expect(deltasText(events)).toBe("Jawaban terbaru dari coach.");

    expect(calls).toHaveLength(2);
    const [, summaryCall] = calls;
    expect(summaryCall?.body.stream).toBe(false);
    const summaryMessages = summaryCall?.body.messages as Array<{
      content: string;
    }>;
    expect(summaryMessages[1]?.content).toContain("pesan-1");
    expect(summaryMessages[1]?.content).not.toContain("pesan-29");
    expect(summaryMessages[1]?.content).not.toContain("pesan-35");

    const settings = await env.DB.prepare(
      "SELECT key, value FROM settings WHERE key IN ('chat_summary', 'chat_summary_count')"
    ).all<{ key: string; value: string }>();
    const map = Object.fromEntries(
      settings.results.map((row) => [row.key, row.value])
    );
    expect(map.chat_summary).toBe("Ringkasan baru dari AI.");
    expect(map.chat_summary_count).toBe("27"); // total 35 + 2 pesan baru = 37; cutoff 37 - 10 = 27
  });
});

describe("chat multi-roadmap", () => {
  it("proposal menarget roadmap terpilih (bukan terbaru) dan prompt memuat semua roadmap aktif", async () => {
    await createProvider();
    const selectedRoadmap = await seedRoadmap(
      ["available", "locked"],
      ["Konsep Lama", "Kedua Lama"],
      { createdAt: "2026-12-20T00:00:00.000Z", title: "Goal Lama" }
    );
    const newestRoadmap = await seedRoadmap(["available"], ["Konsep Baru"], {
      createdAt: "2026-12-22T00:00:00.000Z",
      title: "Goal Baru",
    });
    const [conceptId] = selectedRoadmap.conceptIds;
    if (!conceptId) {
      expect.unreachable();
      return;
    }
    const selectRes = await SELF.fetch(
      `${API}/roadmaps/${selectedRoadmap.roadmapId}/select`,
      { method: "POST" }
    );
    expect(selectRes.status).toBe(200);
    const calls = mockAiQueues([
      sseToolCall("call_selected", "propose_roadmap_update", {
        summary: "Perjelas konsep di roadmap terpilih",
        operations: [
          {
            op: "update_concept",
            concept_id: conceptId,
            title: "Konsep Lama Revisi",
          },
        ],
      }),
      sseText("Usulan menunggu persetujuan di halaman Roadmap."),
    ]);

    const res = await chatPost("Perjelas konsep pertama di roadmap ini");
    expect(res.status).toBe(200);
    const events = parseSse(await res.text());
    const done = events.find(
      (event): event is Extract<ChatStreamEvent, { type: "done" }> =>
        event.type === "done"
    );
    expect(done?.proposalIds).toHaveLength(1);

    const system = (
      (calls[0]?.body.messages ?? []) as Array<{ content: string }>
    )[0]?.content;
    expect(system).toContain('Roadmap terpilih untuk chat: "Goal Lama"');
    expect(system).toContain("Goal Baru");
    expect(system).toContain("Gabung roadmap yang ada atau buat roadmap baru?");
    expect(system).toContain("open_onboarding");
    expect(system).toContain(
      "Selesaikan atau arsipkan salah satu roadmap dulu."
    );

    const pending = await env.DB.prepare(
      "SELECT roadmap_id, status FROM roadmap_proposals"
    ).all<{ roadmap_id: string; status: string }>();
    expect(pending.results).toEqual([
      { roadmap_id: selectedRoadmap.roadmapId, status: "pending" },
    ]);
    expect(pending.results[0]?.roadmap_id).not.toBe(newestRoadmap.roadmapId);
  });

  it("open_onboarding mengisi outcome saat slot tersedia dan menolak saat sudah 3 roadmap aktif", async () => {
    await createProvider();
    await seedRoadmap(["available"], ["Konsep Satu"], {
      createdAt: "2026-12-20T00:00:00.000Z",
      title: "Goal Satu",
    });
    const calls = mockAiQueues([
      sseToolCall("call_open", "open_onboarding", {
        outcome: "Belajar Rust untuk CLI harian",
      }),
      sseText("Onboarding sudah disiapkan; tekan Buat roadmap."),
    ]);
    const res = await chatPost("Mau belajar Rust untuk CLI harian");
    expect(res.status).toBe(200);
    const events = parseSse(await res.text());
    const done = events.find(
      (event): event is Extract<ChatStreamEvent, { type: "done" }> =>
        event.type === "done"
    );
    expect(done?.onboardingOutcome).toBe("Belajar Rust untuk CLI harian");
    const toolMessages = (
      (calls[1]?.body.messages ?? []) as Array<{
        content: string;
        role: string;
      }>
    ).filter((message) => message.role === "tool");
    const toolOutput = JSON.parse(toolMessages[0]?.content ?? "{}") as {
      action?: string;
      ok?: boolean;
    };
    expect(toolOutput).toMatchObject({
      ok: true,
      action: "open_onboarding",
    });
    const goalCount = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM goals"
    ).first<{ total: number }>();
    expect(goalCount?.total).toBe(1);

    await seedRoadmap(["available"], ["Konsep Dua"], {
      createdAt: "2026-12-21T00:00:00.000Z",
      title: "Goal Dua",
    });
    await seedRoadmap(["available"], ["Konsep Tiga"], {
      createdAt: "2026-12-22T00:00:00.000Z",
      title: "Goal Tiga",
    });
    vi.restoreAllMocks();
    const blockedCalls = mockAiQueues([
      sseToolCall("call_open_blocked", "open_onboarding", {
        outcome: "Belajar Rust untuk CLI harian",
      }),
      sseText("Selesaikan atau arsipkan salah satu roadmap dulu."),
    ]);
    const blockedRes = await chatPost("Mau belajar Rust lagi");
    expect(blockedRes.status).toBe(200);
    const blockedEvents = parseSse(await blockedRes.text());
    const blockedDone = blockedEvents.find(
      (event): event is Extract<ChatStreamEvent, { type: "done" }> =>
        event.type === "done"
    );
    expect(blockedDone?.onboardingOutcome).toBeNull();
    const blockedToolMessages = (
      (blockedCalls[1]?.body.messages ?? []) as Array<{
        content: string;
        role: string;
      }>
    ).filter((message) => message.role === "tool");
    expect(blockedToolMessages[0]?.content.toLowerCase()).toContain(
      "selesaikan atau arsipkan salah satu roadmap dulu"
    );
    const timeline = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM chat_messages WHERE role = 'assistant'"
    ).first<{ total: number }>();
    expect(timeline?.total).toBe(2);
  });
});
