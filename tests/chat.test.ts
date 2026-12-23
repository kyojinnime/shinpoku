import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatStreamEvent, RoadmapProposalDto } from "../src/shared/chat";
import type { ConceptStatus, RoadmapDto } from "../src/shared/roadmap";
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

interface SeededRoadmap {
  conceptIds: string[];
  goalId: string;
  roadmapId: string;
}

async function seedRoadmap(
  statuses: ConceptStatus[] = ["available", "locked"],
  titles: string[] = ["Konsep Satu", "Konsep Dua"]
): Promise<SeededRoadmap> {
  const goalId = crypto.randomUUID();
  const roadmapId = crypto.randomUUID();
  const now = new Date().toISOString();
  const conceptIds = statuses.map(() => crypto.randomUUID());
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      "INSERT INTO goals (id, title, outcome, level, minutes_per_day, days_per_week, status, created_at, updated_at) VALUES (?, 'Goal Uji', 'Menguasai konsep uji', 'pemula', 20, 5, 'active', ?, ?)"
    ).bind(goalId, now, now),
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
    expect(requestMessages[0]?.content).toContain("Ringkasan lama percakapan.");
    expect(requestMessages[0]?.content).toContain("Goal Uji");
    expect(requestMessages[0]?.content).toContain("Konsep Satu");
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
      // biome-ignore lint/performance/noAwaitInLoops: approve dijalankan berurutan agar semua kasus memakai versi roadmap yang sama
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
