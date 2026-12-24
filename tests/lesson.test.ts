import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encryptSecret } from "../src/worker/lib/crypto";
import { validateLessonDraft } from "../src/worker/lib/lesson-schema";
import { resetDatabase } from "./reset-db";

const API = "http://example.com/api";
const SOURCE_URL = "https://developer.mozilla.org/en-US/docs/Web/JavaScript";

const VALID_LESSON = {
  objective: "Menjelaskan konsep satu dan menerapkannya pada contoh.",
  explanation:
    "Konsep satu adalah dasar yang menghubungkan input dengan hasil yang bisa diperiksa.",
  worked_example: {
    title: "Contoh benar konsep satu",
    steps: [
      "Tentukan input yang diberikan.",
      "Jalankan langkah konsep satu secara berurutan.",
      "Periksa output terhadap tujuan.",
    ],
    code: "const hasil = satu(input);",
    output: "output yang sesuai",
  },
  common_mistakes: [
    {
      mistake: "Melewati langkah kedua",
      correction: "Selalu jalankan langkah kedua sebelum memeriksa output.",
    },
  ],
  warmup_prediction: {
    prompt: "Apa kira-kira outputnya?",
    answer: "Output yang sesuai dengan tujuan.",
  },
  quick_check: [
    {
      question: "Apa langkah pertama konsep satu?",
      options: ["Menentukan input", "Menghapus output", "Melewati proses"],
      correct_index: 0,
      explanation: "Langkah pertama adalah menentukan input yang diberikan.",
    },
  ],
  teach_back_prompt: "Jelaskan konsep satu dengan kata-katamu sendiri.",
  teach_back_rubric: [
    "Menyebut input dan output",
    "Menjelaskan urutan langkah",
  ],
  application_task: {
    prompt: "Terapkan konsep satu pada kasus baru dan jelaskan langkahnya.",
    rubric: ["Menentukan input", "Memeriksa output"],
    reference_answer: "Tentukan input, jalankan langkah, lalu periksa output.",
  },
  review_application_prompt:
    "Terapkan konsep satu pada situasi berbeda dan jelaskan alasan tiap langkah.",
  sources: [{ url: SOURCE_URL, quote: "Kutipan sumber." }],
};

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

function chatCompletion(text: string): Response {
  return jsonResponse({
    choices: [{ message: { content: text } }],
    usage: { prompt_tokens: 700, completion_tokens: 300 },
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

function mockAi(responses: string[]): Record<string, unknown>[] {
  const calls: Record<string, unknown>[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const url = resolveUrl(input);
    if (!url.startsWith("https://opencode.ai/")) {
      throw new Error(`fetch tak terduga: ${url}`);
    }
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    calls.push(body);
    const next = responses.shift();
    if (next === undefined) {
      throw new Error("Tidak ada respons AI mock tersisa");
    }
    return Promise.resolve(chatCompletion(next));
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

function gradeJson(score: number): string {
  return JSON.stringify({
    score,
    what_right: "Kamu menyebut inti konsep dengan benar.",
    what_wrong: "Contoh masih kurang spesifik.",
    explanation:
      "Konsep satu menghubungkan input dengan output yang diperiksa.",
    reference_answer: "Tentukan input, jalankan langkah, periksa output.",
    next_step: "Jelaskan ulang dengan contoh nyata yang berbeda.",
  });
}

async function seedRoadmap(): Promise<{
  conceptId: string;
  goalId: string;
  roadmapId: string;
}> {
  const goalId = crypto.randomUUID();
  const roadmapId = crypto.randomUUID();
  const conceptId = crypto.randomUUID();
  const sourceId = crypto.randomUUID();
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO goals (id, title, outcome, level, minutes_per_day, days_per_week, status, created_at, updated_at) VALUES (?, 'Goal Uji', 'Menguasai konsep uji', 'pemula', 20, 5, 'active', ?, ?)"
    ).bind(goalId, now, now),
    env.DB.prepare(
      "INSERT INTO roadmaps (id, goal_id, version, status, summary, approved_at, created_at) VALUES (?, ?, 1, 'active', 'Ringkasan roadmap uji.', ?, ?)"
    ).bind(roadmapId, goalId, now, now),
    env.DB.prepare(
      "INSERT INTO sources (id, url, title, publisher, fetched_at, quote, created_at) VALUES (?, ?, 'MDN', 'Mozilla', ?, 'Kutipan sumber.', ?)"
    ).bind(sourceId, SOURCE_URL, now, now),
    env.DB.prepare(
      "INSERT INTO concepts (id, roadmap_id, title, objective, why, mastery_criteria, position, status, created_at) VALUES (?, ?, 'Konsep Satu', 'Menjelaskan konsep satu dengan contoh.', 'Alasan konsep satu penting.', ?, 1, 'available', ?)"
    ).bind(
      conceptId,
      roadmapId,
      JSON.stringify(["Menjelaskan konsep satu", "Memberi contoh"]),
      now
    ),
    env.DB.prepare(
      "INSERT INTO concept_sources (concept_id, source_id) VALUES (?, ?)"
    ).bind(conceptId, sourceId),
  ]);
  return { conceptId, goalId, roadmapId };
}

function lessonJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ ...VALID_LESSON, ...overrides });
}

describe("validasi mini-lesson", () => {
  it("menerima lesson valid dan menolak URL sumber di luar sumber Concept", () => {
    const allowed = new Set([SOURCE_URL]);
    expect(validateLessonDraft(VALID_LESSON, allowed).ok).toBe(true);
    const bad = validateLessonDraft(
      {
        ...VALID_LESSON,
        sources: [{ url: "https://contoh-karangan.invalid/x", quote: "x" }],
      },
      allowed
    );
    expect(bad.ok).toBe(false);
    expect(bad.reason).toContain("tidak berasal dari sumber Concept");
  });

  it("menerima maksimal 5 sumber unik dari sumber Concept dan menolak lebih/duplikat", () => {
    const urls = Array.from(
      { length: 6 },
      (_, index) => `https://docs.example.org/sumber-${index}`
    );
    const allowed = new Set(urls);
    const five = validateLessonDraft(
      {
        ...VALID_LESSON,
        sources: urls.slice(0, 5).map((url) => ({ url, quote: "Kutipan." })),
      },
      allowed
    );
    expect(five.ok).toBe(true);
    const six = validateLessonDraft(
      {
        ...VALID_LESSON,
        sources: urls.map((url) => ({ url, quote: "Kutipan." })),
      },
      allowed
    );
    expect(six.ok).toBe(false);
    const duplicate = validateLessonDraft(
      {
        ...VALID_LESSON,
        sources: [
          { url: urls[0], quote: "A" },
          { url: urls[0], quote: "B" },
        ],
      },
      allowed
    );
    expect(duplicate.ok).toBe(false);
    expect(duplicate.reason).toContain("duplikat");
  });

  it("menolak quick_check kosong dan correct_index di luar options", () => {
    const allowed = new Set([SOURCE_URL]);
    const noQuiz = validateLessonDraft(
      { ...VALID_LESSON, quick_check: [] },
      allowed
    );
    expect(noQuiz.ok).toBe(false);
    const badIndex = validateLessonDraft(
      {
        ...VALID_LESSON,
        quick_check: [
          {
            ...VALID_LESSON.quick_check[0],
            correct_index: 9,
          },
        ],
      },
      allowed
    );
    expect(badIndex.ok).toBe(false);
  });
});

describe("GET /api/today/lesson", () => {
  it("membuat lesson lazy, menyimpan, memakai ulang cache, dan mencatat usage lesson", async () => {
    await createProvider();
    const seeded = await seedRoadmap();
    const calls = mockAi([lessonJson()]);

    const todayRes = await SELF.fetch(`${API}/today`);
    expect(todayRes.status).toBe(200);
    const first = await SELF.fetch(`${API}/today/lesson`);
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as {
      mode: string;
      lesson: {
        isFallback: boolean;
        objective: string;
        quickCheck: Array<{ options: string[] }>;
        sources: Array<{ url: string }>;
      };
      recap: string | null;
    };
    expect(firstBody.mode).toBe("full");
    expect(firstBody.lesson.isFallback).toBe(false);
    expect(firstBody.lesson.quickCheck[0]?.options).toEqual([
      "Menentukan input",
      "Menghapus output",
      "Melewati proses",
    ]);
    expect(firstBody.lesson.quickCheck[0]).not.toHaveProperty("correct_index");
    expect(firstBody.lesson.sources[0]?.url).toBe(SOURCE_URL);
    expect(firstBody.recap).toBeNull();

    const second = await SELF.fetch(`${API}/today/lesson`);
    expect(second.status).toBe(200);
    expect(calls).toHaveLength(1);

    const stored = await env.DB.prepare(
      "SELECT concept_id, is_fallback, variant FROM concept_lessons"
    ).first<{ concept_id: string; is_fallback: number; variant: number }>();
    expect(stored).toEqual({
      concept_id: seeded.conceptId,
      is_fallback: 0,
      variant: 0,
    });
    const usage = await env.DB.prepare(
      "SELECT purpose, tokens_in, tokens_out FROM usage_records"
    ).all<{ purpose: string; tokens_in: number; tokens_out: number }>();
    expect(usage.results).toEqual([
      { purpose: "lesson", tokens_in: 700, tokens_out: 300 },
    ]);
  });

  it("AI invalid dua kali → fallback jujur disimpan, lalu upgrade dicoba pada sesi berikutnya", async () => {
    await createProvider();
    await seedRoadmap();
    const calls = mockAi(["bukan json", JSON.stringify({ objective: "x" })]);

    await SELF.fetch(`${API}/today`);
    const first = await SELF.fetch(`${API}/today/lesson`);
    expect(first.status).toBe(200);
    const fallbackBody = (await first.json()) as {
      lesson: {
        isFallback: boolean;
        quickCheck: unknown[];
        objective: string;
        sources: Array<{ url: string }>;
      };
    };
    expect(fallbackBody.lesson.isFallback).toBe(true);
    expect(fallbackBody.lesson.quickCheck).toEqual([]);
    expect(fallbackBody.lesson.objective).toContain("Menjelaskan konsep satu");
    expect(fallbackBody.lesson.sources.map((source) => source.url)).toEqual([
      SOURCE_URL,
    ]);
    expect(calls).toHaveLength(2);

    // Sesi yang sama tidak mencoba upgrade lagi.
    await SELF.fetch(`${API}/today/lesson`);
    expect(calls).toHaveLength(2);

    // Simulasikan sesi hari berikutnya (sesi lama dipindah tanggalnya).
    await env.DB.prepare(
      "UPDATE sessions SET local_date = '2000-01-01', status = 'completed'"
    ).run();
    await SELF.fetch(`${API}/today`);
    mockAi([
      lessonJson({
        explanation: `${VALID_LESSON.explanation} Sudut baru yang berbeda.`,
      }),
    ]);
    const upgraded = await SELF.fetch(`${API}/today/lesson`);
    const upgradedBody = (await upgraded.json()) as {
      lesson: { isFallback: boolean };
    };
    expect(upgradedBody.lesson.isFallback).toBe(false);
    const row = await env.DB.prepare(
      "SELECT is_fallback FROM concept_lessons"
    ).first<{ is_fallback: number }>();
    expect(row?.is_fallback).toBe(0);
  });

  it("tanpa provider tetap fallback tanpa memanggil fetch", async () => {
    await seedRoadmap();
    await SELF.fetch(`${API}/today`);
    const spy = vi.spyOn(globalThis, "fetch");
    const res = await SELF.fetch(`${API}/today/lesson`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { lesson: { isFallback: boolean } };
    expect(body.lesson.isFallback).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });

  it("riset per konsep menyinkronkan, menggabungkan sumber lama tanpa duplikat, dan menandai sudah diriset", async () => {
    await createProvider();
    await configureTavily();
    const seeded = await seedRoadmap();
    const newUrl = "https://docs.example.org/generics";
    const thirdUrl =
      "https://www.typescriptlang.org/docs/handbook/2/generics.html";
    const videoUrl = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(videoUrl)}&format=json`;
    const aiBodies: Record<string, unknown>[] = [];
    const tavilyQueries: string[] = [];
    let oembedCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = resolveUrl(input);
      if (url.startsWith("https://opencode.ai/")) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        aiBodies.push(body);
        return Promise.resolve(
          chatCompletion(
            lessonJson({
              explanation:
                "Materi baru disusun dari gabungan sumber lama dan hasil riset web.",
              sources: [
                { url: newUrl, quote: "Kutipan halaman docs." },
                { url: thirdUrl, quote: "Kutipan handbook." },
              ],
            })
          )
        );
      }
      if (url === "https://api.tavily.com/search") {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const query = String(body.query);
        tavilyQueries.push(query);
        if (query.toLowerCase().includes("youtube")) {
          return Promise.resolve(
            jsonResponse({
              results: [
                {
                  title: "Video Generics",
                  url: videoUrl,
                  content: "Snippet video generics",
                  score: 0.8,
                },
              ],
            })
          );
        }
        return Promise.resolve(
          jsonResponse({
            results: [
              {
                title: "MDN Duplikat",
                url: SOURCE_URL,
                content: "MDN snippet",
                score: 0.95,
              },
              {
                title: "Docs Generics",
                url: newUrl,
                content: "Docs snippet",
                score: 0.9,
              },
              {
                title: "TS Handbook",
                url: thirdUrl,
                content: "Handbook snippet",
                score: 0.85,
              },
            ],
          })
        );
      }
      if (url === SOURCE_URL || url === newUrl || url === thirdUrl) {
        return Promise.resolve(
          new Response(
            `<html><body><h1>Halaman</h1><p>Isi halaman ${url}</p></body></html>`,
            { status: 200, headers: { "content-type": "text/html" } }
          )
        );
      }
      if (url === oembedUrl) {
        oembedCalls += 1;
        return Promise.resolve(
          jsonResponse({
            title: "Video Generics",
            author_name: "Channel TS",
          })
        );
      }
      throw new Error(`fetch tak terduga: ${url}`);
    });

    await SELF.fetch(`${API}/today`);
    const first = await SELF.fetch(`${API}/today/lesson`);
    expect(first.status).toBe(200);
    const body = (await first.json()) as {
      lesson: {
        explanation: string;
        sources: Array<{
          kind: string;
          publisher: string;
          quote: string;
          title: string;
          url: string;
        }>;
      };
    };
    const urls = body.lesson.sources.map((source) => source.url);
    expect(urls).toHaveLength(4);
    expect(new Set(urls).size).toBe(4);
    expect(urls).toContain(SOURCE_URL);
    expect(urls).toContain(newUrl);
    expect(urls).toContain(thirdUrl);
    expect(urls).toContain(videoUrl);
    expect(
      body.lesson.sources.find((source) => source.url === videoUrl)
    ).toMatchObject({
      kind: "video",
      title: "Video Generics",
      publisher: "Channel TS",
    });
    expect(
      body.lesson.sources.find((source) => source.url === newUrl)
    ).toMatchObject({ kind: "article", title: "Docs Generics" });
    expect(tavilyQueries).toHaveLength(2);
    expect(
      tavilyQueries.some(
        (query) =>
          query.includes("Konsep Satu") &&
          query.includes("Menjelaskan konsep satu")
      )
    ).toBe(true);
    expect(oembedCalls).toBe(1);
    expect(aiBodies).toHaveLength(1);
    const [firstAiBody] = aiBodies;
    if (!firstAiBody) {
      expect.unreachable();
      return;
    }
    const userPrompt = (
      firstAiBody.messages as Array<{ content: string; role: string }>
    )[1]?.content;
    expect(userPrompt).toContain(newUrl);
    expect(userPrompt).toContain(thirdUrl);
    expect(userPrompt).toContain(videoUrl);

    const marker = await env.DB.prepare(
      "SELECT researched_at FROM concepts WHERE id = ?"
    )
      .bind(seeded.conceptId)
      .first<{ researched_at: string | null }>();
    expect(marker?.researched_at).toBeTruthy();
    const sourceRows = await env.DB.prepare(
      "SELECT url, COUNT(*) AS total FROM sources GROUP BY url ORDER BY url ASC"
    ).all<{ url: string; total: number }>();
    expect(sourceRows.results).toHaveLength(4);
    expect(sourceRows.results.every((row) => row.total === 1)).toBe(true);
    const links = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM concept_sources WHERE concept_id = ?"
    )
      .bind(seeded.conceptId)
      .first<{ total: number }>();
    expect(links?.total).toBe(4);
    const usage = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM usage_records WHERE purpose = 'lesson'"
    ).first<{ total: number }>();
    expect(usage?.total).toBe(1);

    const second = await SELF.fetch(`${API}/today/lesson`);
    expect(second.status).toBe(200);
    expect(aiBodies).toHaveLength(1);
    expect(tavilyQueries).toHaveLength(2);
    expect(oembedCalls).toBe(1);
  });

  it("Tavily gagal total saat riset konsep: lesson tetap dibuat tanpa sumber dan tidak riset ulang", async () => {
    await createProvider();
    await configureTavily();
    const seeded = await seedRoadmap();
    await env.DB.prepare("DELETE FROM concept_sources").run();
    await env.DB.prepare("DELETE FROM sources").run();
    let tavilyCalls = 0;
    let aiCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = resolveUrl(input);
      if (url === "https://api.tavily.com/search") {
        tavilyCalls += 1;
        return Promise.resolve(jsonResponse({ error: "down" }, 500));
      }
      if (url.startsWith("https://opencode.ai/")) {
        aiCalls += 1;
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const messages = body.messages as Array<{ content: string }>;
        expect(messages[1]?.content).toContain("TIDAK ADA SUMBER");
        return Promise.resolve(chatCompletion(lessonJson({ sources: [] })));
      }
      throw new Error(`fetch tak terduga: ${url}`);
    });

    await SELF.fetch(`${API}/today`);
    const first = await SELF.fetch(`${API}/today/lesson`);
    expect(first.status).toBe(200);
    const body = (await first.json()) as {
      lesson: { isFallback: boolean; sources: unknown[] };
    };
    expect(body.lesson.isFallback).toBe(false);
    expect(body.lesson.sources).toEqual([]);
    expect(tavilyCalls).toBe(2);
    expect(aiCalls).toBe(1);
    const marker = await env.DB.prepare(
      "SELECT researched_at FROM concepts WHERE id = ?"
    )
      .bind(seeded.conceptId)
      .first<{ researched_at: string | null }>();
    expect(marker?.researched_at).toBeTruthy();

    await SELF.fetch(`${API}/today/lesson`);
    expect(aiCalls).toBe(1);
    expect(tavilyCalls).toBe(2);
  });

  it("Tavily kosong saat riset konsep: lesson tetap dibuat tanpa sumber", async () => {
    await createProvider();
    await configureTavily();
    await seedRoadmap();
    await env.DB.prepare("DELETE FROM concept_sources").run();
    await env.DB.prepare("DELETE FROM sources").run();
    const tavilyQueries: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = resolveUrl(input);
      if (url === "https://api.tavily.com/search") {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        tavilyQueries.push(String(body.query));
        return Promise.resolve(jsonResponse({ results: [] }));
      }
      if (url.startsWith("https://opencode.ai/")) {
        return Promise.resolve(chatCompletion(lessonJson({ sources: [] })));
      }
      throw new Error(`fetch tak terduga: ${url}`);
    });

    await SELF.fetch(`${API}/today`);
    const res = await SELF.fetch(`${API}/today/lesson`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      lesson: { isFallback: boolean; sources: unknown[] };
    };
    expect(body.lesson.isFallback).toBe(false);
    expect(body.lesson.sources).toEqual([]);
    expect(tavilyQueries).toHaveLength(2);
    const sources = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM sources"
    ).first<{ total: number }>();
    expect(sources?.total).toBe(0);
  });

  it("lesson lama yang tersimpan di-upgrade sekali dengan riset dan ditulis ulang", async () => {
    await createProvider();
    await configureTavily();
    const seeded = await seedRoadmap();
    const newUrl = "https://docs.example.org/generics";
    const oldLesson = {
      ...VALID_LESSON,
      explanation:
        "Materi lama sebelum fitur sumber referensi ditambahkan ke aplikasi.",
      sources: [],
    };
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO concept_lessons (concept_id, content, is_fallback, needs_regeneration, variant, created_at, updated_at) VALUES (?, ?, 0, 0, 0, ?, ?)"
    )
      .bind(seeded.conceptId, JSON.stringify(oldLesson), now, now)
      .run();
    let aiCalls = 0;
    let tavilyCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = resolveUrl(input);
      if (url.startsWith("https://opencode.ai/")) {
        aiCalls += 1;
        return Promise.resolve(
          chatCompletion(
            lessonJson({
              explanation:
                "Materi baru hasil tulis ulang dengan sumber riset terbaru.",
              sources: [{ url: newUrl, quote: "Kutipan riset baru." }],
            })
          )
        );
      }
      if (url === "https://api.tavily.com/search") {
        tavilyCalls += 1;
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (String(body.query).toLowerCase().includes("youtube")) {
          return Promise.resolve(jsonResponse({ results: [] }));
        }
        return Promise.resolve(
          jsonResponse({
            results: [
              {
                title: "Docs Generics",
                url: newUrl,
                content: "Docs snippet",
                score: 0.9,
              },
            ],
          })
        );
      }
      if (url === newUrl || url === SOURCE_URL) {
        return Promise.resolve(
          new Response("<html><body><p>Isi docs generics.</p></body></html>", {
            status: 200,
            headers: { "content-type": "text/html" },
          })
        );
      }
      throw new Error(`fetch tak terduga: ${url}`);
    });

    await SELF.fetch(`${API}/today`);
    const first = await SELF.fetch(`${API}/today/lesson`);
    expect(first.status).toBe(200);
    const body = (await first.json()) as {
      lesson: {
        explanation: string;
        sources: Array<{ url: string }>;
      };
    };
    expect(body.lesson.explanation).toContain("Materi baru hasil tulis ulang");
    expect(body.lesson.sources.map((source) => source.url)).toContain(newUrl);
    expect(aiCalls).toBe(1);
    expect(tavilyCalls).toBe(2);
    const stored = await env.DB.prepare(
      "SELECT content FROM concept_lessons WHERE concept_id = ?"
    )
      .bind(seeded.conceptId)
      .first<{ content: string }>();
    expect(stored?.content).toContain("Materi baru hasil tulis ulang");
    const marker = await env.DB.prepare(
      "SELECT researched_at FROM concepts WHERE id = ?"
    )
      .bind(seeded.conceptId)
      .first<{ researched_at: string | null }>();
    expect(marker?.researched_at).toBeTruthy();

    const second = await SELF.fetch(`${API}/today/lesson`);
    expect(second.status).toBe(200);
    expect(aiCalls).toBe(1);
    expect(tavilyCalls).toBe(2);
  });

  it("feedback penilaian menampilkan sumber konsep yang sama tanpa riset atau AI tambahan", async () => {
    await createProvider();
    const seeded = await seedRoadmap();
    const now = new Date().toISOString();
    await env.DB.prepare("UPDATE concepts SET researched_at = ? WHERE id = ?")
      .bind(now, seeded.conceptId)
      .run();
    await env.DB.prepare(
      "INSERT INTO concept_lessons (concept_id, content, is_fallback, needs_regeneration, variant, created_at, updated_at) VALUES (?, ?, 0, 0, 0, ?, ?)"
    )
      .bind(seeded.conceptId, JSON.stringify(VALID_LESSON), now, now)
      .run();
    const calls = mockAi([gradeJson(4)]);

    await SELF.fetch(`${API}/today`);
    const res = await SELF.fetch(`${API}/today/teach-back`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        answer:
          "Konsep satu menerima input, menjalankan langkah, lalu memeriksa output.",
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      passed: boolean;
      sources: Array<{
        kind: string;
        publisher: string;
        title: string;
        url: string;
      }>;
    };
    expect(body.passed).toBe(true);
    expect(body.sources).toHaveLength(1);
    expect(body.sources[0]).toMatchObject({
      url: SOURCE_URL,
      title: "MDN",
      publisher: "Mozilla",
      kind: "article",
    });
    expect(calls).toHaveLength(1);
  });

  it("proposal update Concept menghapus cache lesson dan bukti teach-back", async () => {
    await createProvider();
    const seeded = await seedRoadmap();
    mockAi([lessonJson()]);
    await SELF.fetch(`${API}/today`);
    await SELF.fetch(`${API}/today/lesson`);
    await env.DB.prepare(
      "UPDATE concepts SET teach_back_passed = 1 WHERE id = ?"
    )
      .bind(seeded.conceptId)
      .run();
    const proposalId = crypto.randomUUID();
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO roadmap_proposals (id, roadmap_id, channel, patch, summary, status, created_at) VALUES (?, ?, 'app', ?, 'Ubah tujuan konsep', 'pending', ?)"
    )
      .bind(
        proposalId,
        seeded.roadmapId,
        JSON.stringify({
          operations: [
            {
              op: "update_concept",
              concept_id: seeded.conceptId,
              objective: "Tujuan baru yang terukur untuk konsep satu.",
            },
          ],
        }),
        now
      )
      .run();

    const approve = await SELF.fetch(
      `${API}/roadmap/proposals/${proposalId}/approve`,
      { method: "POST" }
    );
    expect(approve.status).toBe(200);
    const lessonCount = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM concept_lessons"
    ).first<{ total: number }>();
    expect(lessonCount?.total).toBe(0);
    const concept = await env.DB.prepare(
      "SELECT objective, teach_back_passed, lesson_variant FROM concepts WHERE id = ?"
    )
      .bind(seeded.conceptId)
      .first<Record<string, unknown>>();
    expect(concept).toEqual({
      objective: "Tujuan baru yang terukur untuk konsep satu.",
      teach_back_passed: 0,
      lesson_variant: 0,
    });
  });
});
