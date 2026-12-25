import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encryptSecret } from "../src/worker/lib/crypto";
import { validateRoadmapDraft } from "../src/worker/lib/roadmap-schema";
import { resetDatabase } from "./reset-db";

const API = "http://example.com/api";

beforeEach(resetDatabase);

afterEach(() => {
  vi.restoreAllMocks();
});

interface TestSource {
  quote: string;
  url: string;
}

interface TestConcept {
  mastery_criteria: string[];
  objective: string;
  prerequisites: number[];
  sources: TestSource[];
  title: string;
  why: string;
}

interface TestDraft {
  concepts: TestConcept[];
  goal_title: string;
  summary: string;
}

const validDraft: TestDraft = {
  goal_title: "TypeScript Generics untuk Pemula",
  summary: "Roadmap tiga konsep dasar generic TypeScript untuk dipakai harian.",
  concepts: [
    {
      title: "Type Parameter Dasar",
      objective:
        "Menulis fungsi generik sederhana dan menjelaskan tipe parameternya.",
      why: "Fondasi agar fungsi bisa dipakai ulang tanpa kehilangan informasi tipe.",
      mastery_criteria: [
        "Menulis fungsi generik sederhana",
        "Menjelaskan kenapa any tidak dipakai",
      ],
      prerequisites: [],
      sources: [],
    },
    {
      title: "Generic Constraint",
      objective:
        "Membatasi parameter generik dengan extends dan membaca error-nya.",
      why: "Membatasi tipe generik agar properti yang diakses benar-benar ada.",
      mastery_criteria: [
        "Memakai extends keyof pada fungsi",
        "Membaca pesan error constraint",
      ],
      prerequisites: [1],
      sources: [],
    },
    {
      title: "Utility Types Generik",
      objective:
        "Menggunakan Partial, Pick, dan Omit untuk membentuk tipe turunan.",
      why: "Memahami Partial, Pick, dan Omit sebagai bekal membaca tipe bawaan.",
      mastery_criteria: ["Menjelaskan Partial<T> dengan kata sendiri"],
      prerequisites: [1, 2],
      sources: [],
    },
  ],
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function chatCompletion(
  text: string,
  promptTokens = 1200,
  completionTokens = 400
): Response {
  return jsonResponse({
    choices: [{ message: { content: text } }],
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
    },
  });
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

function postGoal(body: unknown) {
  return SELF.fetch(`${API}/goals`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

interface CapturedAiCall {
  body: Record<string, unknown>;
  headers: Headers;
  url: string;
}

function mockAi(aiResponses: string[]): {
  aiCalls: CapturedAiCall[];
  allUrls: string[];
} {
  const aiCalls: CapturedAiCall[] = [];
  const allUrls: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const url = resolveUrl(input);
    allUrls.push(url);
    if (url.startsWith("https://opencode.ai/")) {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      aiCalls.push({ url, body, headers: new Headers(init?.headers) });
      const next = aiResponses.shift();
      if (next === undefined) {
        throw new Error("Tidak ada respons AI mock tersisa");
      }
      return Promise.resolve(chatCompletion(next));
    }
    throw new Error(`fetch tak terduga: ${url}`);
  });
  return { aiCalls, allUrls };
}

interface GoalResponse {
  goal: {
    id: string;
    title: string;
    outcome: string;
    level: string;
    minutesPerDay: number;
    daysPerWeek: number;
    status: string;
  };
  researchSources: number;
  roadmap: {
    id: string;
    version: number;
    status: string;
    summary: string;
    approvedAt: string | null;
    goal: { id: string };
    concepts: Array<{
      id: string;
      title: string;
      why: string;
      masteryCriteria: string[];
      position: number;
      status: string;
      prerequisites: Array<{ id: string; title: string }>;
      sources: Array<{
        url: string;
        title: string;
        publisher: string;
        fetchedAt: string | null;
        quote: string;
      }>;
    }>;
  };
  warning: string | null;
}

describe("POST /api/goals & GET /api/roadmap", () => {
  it("menolak input tidak valid dan menolak saat belum ada provider (tanpa menyimpan data)", async () => {
    const invalidBodies: unknown[] = [
      { outcome: "pendek", level: "pemula" },
      { outcome: "Belajar TypeScript generik", level: "ahli" },
      {
        outcome: "Belajar TypeScript generik",
        level: "pemula",
        minutesPerDay: 4,
      },
      {
        outcome: "Belajar TypeScript generik",
        level: "pemula",
        daysPerWeek: 8,
      },
      { outcome: "Belajar TypeScript generik", level: "pemula", extra: true },
    ];
    await Promise.all(
      invalidBodies.map(async (body) => {
        const res = await postGoal(body);
        expect(res.status, JSON.stringify(body)).toBe(400);
        const parsed = (await res.json()) as { error: { code: string } };
        expect(parsed.error.code).toBe("validation_error");
      })
    );

    const noProvider = await postGoal({
      outcome: "Belajar TypeScript generik dari nol",
      level: "pemula",
    });
    expect(noProvider.status).toBe(400);
    expect(
      ((await noProvider.json()) as { error: { code: string } }).error.code
    ).toBe("no_provider");

    const counts = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM goals) AS goals, (SELECT COUNT(*) FROM roadmaps) AS roadmaps, (SELECT COUNT(*) FROM concepts) AS concepts"
    ).first<{ goals: number; roadmaps: number; concepts: number }>();
    expect(counts).toEqual({ goals: 0, roadmaps: 0, concepts: 0 });
  });

  it("membuat goal + roadmap dari AI (tanpa riset), menyimpan lengkap, dan mencatat usage", async () => {
    await createProvider();
    const { aiCalls } = mockAi([JSON.stringify(validDraft)]);

    const res = await postGoal({
      outcome: "Bisa menulis fungsi generik TypeScript untuk proyek nyata",
      level: "pemula",
    });
    expect(res.status).toBe(201);
    const text = await res.text();
    const data = JSON.parse(text) as GoalResponse;

    expect(data.goal).toMatchObject({
      title: "TypeScript Generics untuk Pemula",
      outcome: "Bisa menulis fungsi generik TypeScript untuk proyek nyata",
      level: "pemula",
      minutesPerDay: 20,
      daysPerWeek: 5,
      status: "active",
    });
    expect(data.researchSources).toBe(0);
    expect(data.warning).toBeNull();
    expect(data.roadmap).toMatchObject({
      version: 1,
      status: "active",
      summary: validDraft.summary,
      goal: { id: data.goal.id },
    });
    expect(data.roadmap.approvedAt).not.toBeNull();
    expect(data.roadmap.concepts.map((c) => c.status)).toEqual([
      "available",
      "locked",
      "locked",
    ]);
    expect(data.roadmap.concepts.map((c) => c.position)).toEqual([1, 2, 3]);
    expect(data.roadmap.concepts[0].masteryCriteria).toEqual([
      "Menulis fungsi generik sederhana",
      "Menjelaskan kenapa any tidak dipakai",
    ]);
    expect(data.roadmap.concepts[1].prerequisites).toEqual([
      { id: data.roadmap.concepts[0].id, title: "Type Parameter Dasar" },
    ]);
    expect(data.roadmap.concepts[2].prerequisites.map((p) => p.title)).toEqual([
      "Type Parameter Dasar",
      "Generic Constraint",
    ]);
    expect(data.roadmap.concepts.every((c) => c.sources.length === 0)).toBe(
      true
    );

    const counts = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM goals) AS goals, (SELECT COUNT(*) FROM roadmaps) AS roadmaps, (SELECT COUNT(*) FROM concepts) AS concepts, (SELECT COUNT(*) FROM concept_prerequisites) AS prereqs, (SELECT COUNT(*) FROM sources) AS sources, (SELECT COUNT(*) FROM concept_sources) AS concept_sources"
    ).first<Record<string, number>>();
    expect(counts).toEqual({
      goals: 1,
      roadmaps: 1,
      concepts: 3,
      prereqs: 3,
      sources: 0,
      concept_sources: 0,
    });

    const usage = await env.DB.prepare(
      "SELECT purpose, provider_id, model, tokens_in, tokens_out, cost_micros, estimated FROM usage_records"
    ).first<Record<string, unknown>>();
    expect(usage).toMatchObject({
      purpose: "roadmap",
      model: "deepseek-v4.1-flash",
      tokens_in: 1200,
      tokens_out: 400,
      // 1200 * 1 + 400 * 2 = 2000 micros
      cost_micros: 2000,
      estimated: 0,
    });

    expect(aiCalls).toHaveLength(1);
    const [call] = aiCalls;
    expect(call.url).toBe(
      "https://opencode.ai/inference/go/openai/v1/chat/completions"
    );
    expect(call.body).toMatchObject({
      model: "deepseek-v4.1-flash",
      max_tokens: 6144,
      temperature: 0.3,
      stream: false,
    });
    const messages = call.body.messages as Array<{
      role: string;
      content: string;
    }>;
    expect(messages[0].role).toBe("system");
    expect(messages[0].content).toContain("HANYA satu objek JSON valid");
    expect(messages[0].content).toContain(
      "setiap URL hanya boleh muncul sekali dalam satu konsep"
    );
    expect(messages[1].content).toContain(
      "Bisa menulis fungsi generik TypeScript"
    );
    expect(messages[1].content).toContain("20 menit/hari, 5 hari/minggu");
    expect(messages[1].content).toContain("TIDAK ADA RISET WEB");

    const roadmapRes = await SELF.fetch(`${API}/roadmap`);
    expect(roadmapRes.status).toBe(200);
    const roadmapBody = (await roadmapRes.json()) as {
      roadmap: GoalResponse["roadmap"];
    };
    expect(roadmapBody.roadmap.id).toBe(data.roadmap.id);
    expect(roadmapBody.roadmap.concepts).toHaveLength(3);

    const goalsRes = await SELF.fetch(`${API}/goals`);
    const goalsBody = (await goalsRes.json()) as {
      goals: Array<{ id: string }>;
    };
    expect(goalsBody.goals.map((g) => g.id)).toEqual([data.goal.id]);
  });

  it("retry sekali saat output AI tidak valid lalu berhasil; dua panggilan AI tercatat", async () => {
    await createProvider();
    const { aiCalls } = mockAi([
      "bukan json sama sekali",
      JSON.stringify(validDraft),
    ]);
    const res = await postGoal({
      outcome: "Belajar generic TypeScript dari dasar",
      level: "paham_dasar",
      minutesPerDay: 30,
      daysPerWeek: 3,
    });
    expect(res.status).toBe(201);
    const data = (await res.json()) as GoalResponse;
    expect(data.goal.minutesPerDay).toBe(30);
    expect(data.goal.daysPerWeek).toBe(3);
    expect(aiCalls).toHaveLength(2);

    const firstMessages = aiCalls[0].body.messages as Array<{
      role: string;
      content: string;
    }>;
    const secondMessages = aiCalls[1].body.messages as Array<{
      role: string;
      content: string;
    }>;
    expect(secondMessages).toHaveLength(firstMessages.length + 2);
    expect(secondMessages.at(-1)?.content).toContain("tidak valid");

    const usageCount = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM usage_records WHERE purpose = 'roadmap'"
    ).first<{ total: number }>();
    expect(usageCount?.total).toBe(2);
    const goalCount = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM goals"
    ).first<{ total: number }>();
    expect(goalCount?.total).toBe(1);
  });

  it("menolak roadmap yang melanggar aturan semantik setelah retry dan tidak menyimpan data setengah jadi", async () => {
    await createProvider();
    const clone = () =>
      JSON.parse(JSON.stringify(validDraft)) as typeof validDraft;
    const cases: Array<{ draft: typeof validDraft; expectText: string }> = [];

    const firstWithPrereq = clone();
    firstWithPrereq.concepts[0].prerequisites = [1];
    cases.push({ draft: firstWithPrereq, expectText: "Konsep pertama" });

    const futurePrereq = clone();
    futurePrereq.concepts[1].prerequisites = [3];
    cases.push({
      draft: futurePrereq,
      expectText: "harus merujuk konsep sebelumnya",
    });

    const missingPrereq = clone();
    missingPrereq.concepts[1].prerequisites = [];
    cases.push({ draft: missingPrereq, expectText: "minimal satu prasyarat" });

    const duplicateTitle = clone();
    duplicateTitle.concepts[1].title = duplicateTitle.concepts[0].title;
    cases.push({ draft: duplicateTitle, expectText: "duplikat" });

    const fabricatedSource = clone();
    fabricatedSource.concepts[0].sources = [
      { url: "https://karangan.example.com/artikel", quote: "karangan" },
    ];
    cases.push({ draft: fabricatedSource, expectText: "sources" });

    const responses: string[] = [];
    for (const item of cases) {
      responses.push(JSON.stringify(item.draft), JSON.stringify(item.draft));
    }
    const { aiCalls } = mockAi(responses);

    for (const item of cases) {
      // biome-ignore lint/performance/noAwaitInLoops: urutan panggilan AI mock harus berurutan sesuai kasus
      const res = await postGoal({
        outcome: "Belajar generic TypeScript dari dasar",
        level: "pemula",
      });
      expect(res.status).toBe(502);
      const body = (await res.json()) as {
        error: { code: string; message: string; details: { reason: string } };
      };
      expect(body.error.code).toBe("invalid_ai_output");
      expect(body.error.details.reason).toContain(item.expectText);
    }
    expect(aiCalls).toHaveLength(cases.length * 2);

    const counts = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM goals) AS goals, (SELECT COUNT(*) FROM roadmaps) AS roadmaps, (SELECT COUNT(*) FROM concepts) AS concepts, (SELECT COUNT(*) FROM sources) AS sources, (SELECT COUNT(*) FROM concept_prerequisites) AS prereqs"
    ).first<Record<string, number>>();
    expect(counts).toEqual({
      goals: 0,
      roadmaps: 0,
      concepts: 0,
      sources: 0,
      prereqs: 0,
    });
  });

  it("memakai Tavily + fetch halaman saat key tersedia dan menyimpan sumber yang dikutip", async () => {
    await createProvider();
    await configureTavily();
    const mdnUrl = "https://developer.mozilla.org/docs/Generics";
    const draft = JSON.parse(JSON.stringify(validDraft)) as typeof validDraft;
    draft.concepts[0].sources = [
      { url: mdnUrl, quote: "Kutipan generics dari MDN" },
    ];

    const aiCalls: CapturedAiCall[] = [];
    const tavilyBodies: Record<string, unknown>[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = resolveUrl(input);
      if (url === "https://api.tavily.com/search") {
        tavilyBodies.push(
          JSON.parse(String(init?.body)) as Record<string, unknown>
        );
        return Promise.resolve(
          jsonResponse({
            results: [
              {
                title: "MDN Generics",
                url: mdnUrl,
                content: "MDN snippet",
                score: 0.9,
              },
            ],
          })
        );
      }
      if (url === mdnUrl) {
        return Promise.resolve(
          new Response(
            "<html><body><h1>Generics</h1><p>Type parameter dan constraint di TypeScript.</p></body></html>",
            { status: 200, headers: { "content-type": "text/html" } }
          )
        );
      }
      if (url.startsWith("https://opencode.ai/")) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        aiCalls.push({ url, body, headers: new Headers(init?.headers) });
        return Promise.resolve(chatCompletion(JSON.stringify(draft)));
      }
      throw new Error(`fetch tak terduga: ${url}`);
    });

    const res = await postGoal({
      outcome: "Belajar generic TypeScript dari dokumentasi resmi",
      level: "pernah_belajar",
    });
    expect(res.status).toBe(201);
    const data = (await res.json()) as GoalResponse;
    expect(data.researchSources).toBe(1);
    expect(data.roadmap.concepts[0].sources).toHaveLength(1);
    expect(data.roadmap.concepts[0].sources[0]).toMatchObject({
      url: mdnUrl,
      title: "MDN Generics",
      publisher: "developer.mozilla.org",
      quote: "Kutipan generics dari MDN",
    });
    expect(data.roadmap.concepts[0].sources[0].fetchedAt).not.toBeNull();
    expect(data.roadmap.concepts[1].sources).toEqual([]);

    expect(tavilyBodies).toHaveLength(3);
    expect(tavilyBodies[0]).toMatchObject({
      max_results: 4,
      search_depth: "basic",
    });
    const userPrompt = (
      aiCalls[0].body.messages as Array<{ content: string }>
    )[1].content;
    expect(userPrompt).toContain("Sumber riset yang boleh dikutip");
    expect(userPrompt).toContain(mdnUrl);
    expect(userPrompt).toContain(
      "Type parameter dan constraint di TypeScript."
    );

    const rows = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM sources) AS sources, (SELECT COUNT(*) FROM concept_sources) AS concept_sources"
    ).first<{ sources: number; concept_sources: number }>();
    expect(rows).toEqual({ sources: 1, concept_sources: 1 });
    const savedSource = await env.DB.prepare(
      "SELECT url, title, publisher, fetched_at, quote FROM sources"
    ).first<Record<string, unknown>>();
    expect(savedSource).toMatchObject({
      url: mdnUrl,
      title: "MDN Generics",
      publisher: "developer.mozilla.org",
      quote: "Kutipan generics dari MDN",
    });
    expect(savedSource?.fetched_at).toBeTruthy();
  });

  it("menolak URL sumber yang tidak ada di hasil riset saat Tavily aktif", async () => {
    await createProvider();
    await configureTavily();
    const draft = JSON.parse(JSON.stringify(validDraft)) as typeof validDraft;
    draft.concepts[0].sources = [
      { url: "https://karangan.example.com/palsu", quote: "URL karangan" },
    ];
    const aiCalls: CapturedAiCall[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = resolveUrl(input);
      if (url === "https://api.tavily.com/search") {
        return Promise.resolve(
          jsonResponse({
            results: [
              {
                title: "MDN Generics",
                url: "https://developer.mozilla.org/docs/Generics",
                content: "MDN snippet",
                score: 0.9,
              },
            ],
          })
        );
      }
      if (url === "https://developer.mozilla.org/docs/Generics") {
        return Promise.resolve(
          new Response("<p>Halaman MDN</p>", {
            status: 200,
            headers: { "content-type": "text/html" },
          })
        );
      }
      if (url.startsWith("https://opencode.ai/")) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        aiCalls.push({ url, body, headers: new Headers(init?.headers) });
        return Promise.resolve(chatCompletion(JSON.stringify(draft)));
      }
      throw new Error(`fetch tak terduga: ${url}`);
    });

    const res = await postGoal({
      outcome: "Belajar generic TypeScript dengan riset web",
      level: "pemula",
    });
    expect(res.status).toBe(502);
    const body = (await res.json()) as {
      error: { code: string; details: { reason: string } };
    };
    expect(body.error.code).toBe("invalid_ai_output");
    expect(body.error.details.reason).toContain(
      "tidak berasal dari hasil riset"
    );
    expect(aiCalls).toHaveLength(2);
    const goals = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM goals"
    ).first<{ total: number }>();
    expect(goals?.total).toBe(0);
  });

  it("budget habis → 402 budget_exceeded tanpa memanggil AI dan tanpa menyimpan goal", async () => {
    await createProvider();
    await env.DB.prepare(
      "UPDATE settings SET value = '0.00001' WHERE key = 'budget_cap_usd'"
    ).run();
    await env.DB.prepare(
      "INSERT INTO usage_records (id, purpose, provider_id, model, tokens_in, tokens_out, cost_micros, estimated, created_at) VALUES (?, 'chat', NULL, 'm', 10, 0, 10, 0, ?)"
    )
      .bind(crypto.randomUUID(), new Date().toISOString())
      .run();

    const spy = vi.spyOn(globalThis, "fetch");
    const res = await postGoal({
      outcome: "Belajar generic TypeScript dengan budget habis",
      level: "pemula",
    });
    expect(res.status).toBe(402);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "budget_exceeded"
    );
    expect(spy).not.toHaveBeenCalled();
    const goals = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM goals"
    ).first<{ total: number }>();
    expect(goals?.total).toBe(0);
  });

  it("GET /api/roadmap mengembalikan 404 saat belum ada goal", async () => {
    const res = await SELF.fetch(`${API}/roadmap`);
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "roadmap_not_found"
    );
  });
});

describe("validateRoadmapDraft", () => {
  it("mendedupe URL sumber duplikat dalam satu konsep tanpa menggagalkan validasi", () => {
    const url = "https://developer.mozilla.org/docs/Generics";
    const draft = JSON.parse(JSON.stringify(validDraft)) as typeof validDraft;
    draft.concepts[0].sources = [
      { url, quote: "Kutipan pertama" },
      { url, quote: "Kutipan duplikat" },
    ];
    const result = validateRoadmapDraft(draft, new Set([url]));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.draft.concepts[0].sources).toEqual([
        { url, quote: "Kutipan pertama" },
      ]);
    }
  });

  it("menolak URL sumber yang tidak berasal dari hasil riset", () => {
    const draft = JSON.parse(JSON.stringify(validDraft)) as typeof validDraft;
    draft.concepts[0].sources = [
      { url: "https://contoh.example/karangan", quote: "Karangan" },
    ];
    const result = validateRoadmapDraft(
      draft,
      new Set(["https://developer.mozilla.org/docs/Generics"])
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain("tidak berasal dari hasil riset");
    }
  });
});
