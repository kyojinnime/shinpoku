import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConceptStatus } from "../src/shared/roadmap";
import type { AnswerResultDto, TodayResponse } from "../src/shared/session";
import { addDaysToLocalDate } from "../src/worker/lib/review";
import { toLocalDateString } from "../src/worker/services/budget";
import { resetDatabase } from "./reset-db";

const API = "http://example.com/api";
const TZ = "Asia/Jakarta";

beforeEach(resetDatabase);

afterEach(() => {
  vi.restoreAllMocks();
});

function todayLocal(): string {
  return toLocalDateString(new Date(), TZ);
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function chatCompletion(text: string): Response {
  return jsonResponse({
    choices: [{ message: { content: text } }],
    usage: { prompt_tokens: 500, completion_tokens: 100 },
  });
}

function gradeJson(
  score: number,
  feedback: string,
  referenceAnswer: string
): string {
  return JSON.stringify({
    score,
    feedback,
    reference_answer: referenceAnswer,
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

interface AiCall {
  body: Record<string, unknown>;
  url: string;
}

function mockAiResponses(responses: string[]): AiCall[] {
  const calls: AiCall[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const url = resolveUrl(input);
    if (!url.startsWith("https://opencode.ai/")) {
      throw new Error(`fetch tak terduga: ${url}`);
    }
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    calls.push({ url, body });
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

interface SeededRoadmap {
  conceptIds: string[];
  goalId: string;
  roadmapId: string;
}

async function seedRoadmap(
  statuses: ConceptStatus[] = ["available", "locked", "locked"]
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
  const titles = ["Konsep Satu", "Konsep Dua", "Konsep Tiga"];
  const criteria = [
    ["Menjelaskan konsep satu", "Memberi contoh satu"],
    ["Menjelaskan konsep dua", "Memberi contoh dua"],
    ["Menjelaskan konsep tiga", "Memberi contoh tiga"],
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
        JSON.stringify(criteria[index] ?? ["Kriteria umum"]),
        index + 1,
        statuses[index] ?? "locked",
        now
      )
    );
    const [firstConceptId] = conceptIds;
    if (index > 0 && firstConceptId) {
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

interface InsertReviewInput {
  conceptId: string;
  dueAt: string;
  intervalDays?: number;
  lapses?: number;
  prompt: string;
  referenceAnswer?: string;
  reps?: number;
  rubric?: string;
}

async function insertReviewItem(input: InsertReviewInput): Promise<string> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO review_items (id, concept_id, prompt, rubric, reference_answer, due_at, interval_days, reps, lapses, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  )
    .bind(
      id,
      input.conceptId,
      input.prompt,
      input.rubric ?? "Sebutkan definisi konsep satu",
      input.referenceAnswer ?? "Konsep satu adalah dasar.",
      input.dueAt,
      input.intervalDays ?? 1,
      input.reps ?? 0,
      input.lapses ?? 0,
      now,
      now
    )
    .run();
  return id;
}

function getToday() {
  return SELF.fetch(`${API}/today`);
}

async function fetchToday(): Promise<TodayResponse> {
  const res = await getToday();
  expect(res.status).toBe(200);
  return (await res.json()) as TodayResponse;
}

function postJson(path: string, body: unknown) {
  return SELF.fetch(`${API}/today/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function postResults(
  path: string,
  body: unknown
): Promise<AnswerResultDto> {
  const res = await postJson(path, body);
  expect(res.status).toBe(200);
  return (await res.json()) as AnswerResultDto;
}

describe("GET /api/today & sesi lazy", () => {
  it("tanpa roadmap mengembalikan 404 roadmap_not_found", async () => {
    const res = await getToday();
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "roadmap_not_found"
    );
  });

  it("membuat sesi lazy sekali, menginterleave review due, dan memilih konsep berikutnya", async () => {
    const seeded = await seedRoadmap();
    const today = todayLocal();
    const [c1, c2] = seeded.conceptIds;
    if (!(c1 && c2)) {
      expect.unreachable();
      return;
    }
    const a1 = await insertReviewItem({
      conceptId: c1,
      dueAt: addDaysToLocalDate(today, -2),
      prompt: "A1",
    });
    const a2 = await insertReviewItem({
      conceptId: c1,
      dueAt: today,
      prompt: "A2",
    });
    const b1 = await insertReviewItem({
      conceptId: c2,
      dueAt: today,
      prompt: "B1",
    });
    await insertReviewItem({
      conceptId: c1,
      dueAt: addDaysToLocalDate(today, 3),
      prompt: "Nanti",
    });

    const first = await fetchToday();
    expect(first.session.status).toBe("active");
    expect(first.goal.title).toBe("Goal Uji");
    expect(first.localDate).toBe(today);
    expect(first.progress).toEqual({ mastered: 0, total: 3 });
    expect(first.session.recall.map((item) => item.reviewItemId)).toEqual([
      a1,
      b1,
      a2,
    ]);
    expect(first.session.recall.map((item) => item.conceptTitle)).toEqual([
      "Konsep Satu",
      "Konsep Dua",
      "Konsep Satu",
    ]);
    expect(first.session.concept).toMatchObject({
      id: c1,
      title: "Konsep Satu",
      status: "learning",
    });
    expect(first.session.concept?.masteryCriteria).toEqual([
      "Menjelaskan konsep satu",
      "Memberi contoh satu",
    ]);
    expect(first.session.teachBackPrompt).toContain("Konsep Satu");
    expect(first.session.teachBackPrompt).toContain("Menjelaskan konsep satu");

    const second = await fetchToday();
    expect(second.session.id).toBe(first.session.id);
    const sessionCount = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM sessions"
    ).first<{ total: number }>();
    expect(sessionCount?.total).toBe(1);
    const c1Row = await env.DB.prepare(
      "SELECT status FROM concepts WHERE id = ?"
    )
      .bind(c1)
      .first<{ status: string }>();
    expect(c1Row?.status).toBe("learning");
  });
});

describe("alur penilaian AI: recall → teach-back", () => {
  it("recall dan teach-back dinilai AI, jadwal review diperbarui, konsep berikutnya terbuka", async () => {
    await createProvider();
    const seeded = await seedRoadmap();
    const today = todayLocal();
    const [c1, c2, c3] = seeded.conceptIds;
    if (!(c1 && c2 && c3)) {
      expect.unreachable();
      return;
    }
    const reviewId = await insertReviewItem({
      conceptId: c1,
      dueAt: today,
      prompt: "Apa itu Konsep Satu?",
      rubric: "Sebutkan definisi konsep satu",
      referenceAnswer: "Konsep satu adalah dasar.",
    });
    const calls = mockAiResponses([
      gradeJson(4, "Jawabanmu tepat dan lengkap.", "Konsep satu adalah dasar."),
      gradeJson(
        3,
        "Cukup jelas, tambahkan contoh konkret.",
        "Contoh acuan teach-back."
      ),
    ]);

    const todayData = await fetchToday();
    expect(todayData.session.recall).toHaveLength(1);
    expect(todayData.session.concept?.title).toBe("Konsep Satu");

    const recall = await postResults("recall", {
      reviewItemId: reviewId,
      answer: "Konsep satu adalah dasar dari segalanya.",
    });
    expect(recall).toMatchObject({
      status: "graded",
      kind: "recall",
      score: 4,
      passed: true,
      feedback: "Jawabanmu tepat dan lengkap.",
      referenceAnswer: "Konsep satu adalah dasar.",
      schedule: {
        intervalDays: 3,
        dueAt: addDaysToLocalDate(today, 3),
      },
      sessionCompleted: false,
    });

    const reviewRow = await env.DB.prepare(
      "SELECT interval_days, due_at, reps, lapses, last_score, last_result FROM review_items WHERE id = ?"
    )
      .bind(reviewId)
      .first<Record<string, unknown>>();
    expect(reviewRow).toEqual({
      interval_days: 3,
      due_at: addDaysToLocalDate(today, 3),
      reps: 1,
      lapses: 0,
      last_score: 4,
      last_result: "pass",
    });

    expect(calls).toHaveLength(1);
    const [firstCall] = calls;
    const firstMessages = firstCall
      ? (firstCall.body.messages as Array<{ content: string }>)
      : [];
    const firstPrompt = firstMessages[1]?.content;
    expect(firstPrompt).toContain("RECALL");
    expect(firstPrompt).toContain("Apa itu Konsep Satu?");
    expect(firstPrompt).toContain("Sebutkan definisi konsep satu");
    expect(firstPrompt).toContain("Konsep satu adalah dasar dari segalanya.");

    const duplicateRecall = await postJson("recall", {
      reviewItemId: reviewId,
      answer: "Jawaban kedua.",
    });
    expect(duplicateRecall.status).toBe(409);
    expect(
      ((await duplicateRecall.json()) as { error: { code: string } }).error.code
    ).toBe("already_answered");

    const teachBack = await postResults("teach-back", {
      answer: "Konsep satu adalah fondasi; contohnya X.",
    });
    expect(teachBack).toMatchObject({
      status: "graded",
      kind: "teach_back",
      score: 3,
      passed: true,
      conceptStatus: "mastered",
      feedback: "Cukup jelas, tambahkan contoh konkret.",
      referenceAnswer: "Contoh acuan teach-back.",
      schedule: { intervalDays: 1, dueAt: addDaysToLocalDate(today, 1) },
      sessionCompleted: true,
    });

    const savedAnswers = await env.DB.prepare(
      "SELECT kind, answer, score, passed, feedback FROM session_answers ORDER BY created_at ASC"
    ).all<Record<string, unknown>>();
    expect(savedAnswers.results).toHaveLength(2);
    expect(savedAnswers.results[0]).toMatchObject({
      kind: "recall",
      answer: "Konsep satu adalah dasar dari segalanya.",
      score: 4,
      passed: 1,
    });
    expect(savedAnswers.results[1]).toMatchObject({
      kind: "teach_back",
      answer: "Konsep satu adalah fondasi; contohnya X.",
      score: 3,
      passed: 1,
    });

    const concepts = await env.DB.prepare(
      "SELECT id, status FROM concepts ORDER BY position ASC"
    ).all<{ id: string; status: string }>();
    expect(concepts.results).toEqual([
      { id: c1, status: "mastered" },
      { id: c2, status: "available" },
      { id: c3, status: "locked" },
    ]);

    const allReviewItems = await env.DB.prepare(
      "SELECT concept_id, due_at, interval_days, reps, lapses, last_score, last_result, rubric, reference_answer FROM review_items ORDER BY created_at ASC"
    ).all<Record<string, unknown>>();
    expect(allReviewItems.results).toHaveLength(2);
    expect(allReviewItems.results[1]).toMatchObject({
      concept_id: c1,
      due_at: addDaysToLocalDate(today, 1),
      interval_days: 1,
      reps: 1,
      lapses: 0,
      last_score: 3,
      last_result: "pass",
      rubric: "Menjelaskan konsep satu; Memberi contoh satu",
      reference_answer: "Contoh acuan teach-back.",
    });

    const sessionRow = await env.DB.prepare(
      "SELECT status, completed_at FROM sessions"
    ).first<{ status: string; completed_at: string | null }>();
    expect(sessionRow?.status).toBe("completed");
    expect(sessionRow?.completed_at).not.toBeNull();

    const usage = await env.DB.prepare(
      "SELECT purpose, tokens_in, tokens_out, cost_micros FROM usage_records ORDER BY created_at ASC"
    ).all<Record<string, unknown>>();
    expect(usage.results).toHaveLength(2);
    expect(usage.results[0]).toMatchObject({
      purpose: "feedback",
      tokens_in: 500,
      tokens_out: 100,
      cost_micros: 700, // 500 * 1 + 100 * 2
    });
    const [, secondCall] = calls;
    const secondMessages = secondCall
      ? (secondCall.body.messages as Array<{ content: string }>)
      : [];
    expect(secondMessages[1]?.content).toContain("TEACH-BACK");

    const afterDone = await fetchToday();
    expect(afterDone.session.status).toBe("completed");
    expect(afterDone.session.recall).toEqual([]);
    expect(afterDone.session.concept).toBeNull();
    expect(afterDone.progress).toEqual({ mastered: 1, total: 3 });

    const afterComplete = await postJson("recall", {
      reviewItemId: reviewId,
      answer: "Terlambat.",
    });
    expect(afterComplete.status).toBe(409);
    expect(
      ((await afterComplete.json()) as { error: { code: string } }).error.code
    ).toBe("session_completed");
  });

  it("teach-back gagal: konsep tetap learning, tanpa review item baru, sesi tetap selesai", async () => {
    await createProvider();
    const seeded = await seedRoadmap();
    const [c1, c2, c3] = seeded.conceptIds;
    if (!(c1 && c2 && c3)) {
      expect.unreachable();
      return;
    }
    mockAiResponses([
      gradeJson(2, "Belum tepat, inti konsepnya terlewat.", "Acuan singkat."),
    ]);

    await fetchToday();
    const result = await postResults("teach-back", {
      answer: "Jawaban yang masih kurang.",
    });
    expect(result).toMatchObject({
      status: "graded",
      kind: "teach_back",
      score: 2,
      passed: false,
      conceptStatus: "learning",
      schedule: null,
      sessionCompleted: true,
    });

    const concepts = await env.DB.prepare(
      "SELECT id, status FROM concepts ORDER BY position ASC"
    ).all<{ id: string; status: string }>();
    expect(concepts.results).toEqual([
      { id: c1, status: "learning" },
      { id: c2, status: "locked" },
      { id: c3, status: "locked" },
    ]);
    const reviewCount = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM review_items"
    ).first<{ total: number }>();
    expect(reviewCount?.total).toBe(0);
    const session = await env.DB.prepare("SELECT status FROM sessions").first<{
      status: string;
    }>();
    expect(session?.status).toBe("completed");
  });

  it("output penilaian tidak valid di-retry sekali lalu berhasil (2 call, 2 usage)", async () => {
    await createProvider();
    const seeded = await seedRoadmap();
    const today = todayLocal();
    const [c1] = seeded.conceptIds;
    if (!c1) {
      expect.unreachable();
      return;
    }
    const reviewId = await insertReviewItem({
      conceptId: c1,
      dueAt: today,
      prompt: "Pertanyaan uji",
    });
    const calls = mockAiResponses([
      "bukan json",
      gradeJson(4, "Tepat sekali.", "Acuan."),
    ]);

    await fetchToday();
    const result = await postResults("recall", {
      reviewItemId: reviewId,
      answer: "Jawaban benar.",
    });
    expect(result.status).toBe("graded");
    expect(result.score).toBe(4);
    expect(calls).toHaveLength(2);
    const retryMessages = calls[1]?.body.messages as Array<{ content: string }>;
    expect(retryMessages.at(-1)?.content).toContain("tidak valid");

    const usageCount = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM usage_records WHERE purpose = 'feedback'"
    ).first<{ total: number }>();
    expect(usageCount?.total).toBe(2);
  });
});

describe("fallback self-check saat AI gagal", () => {
  it("recall: AI gagal dua kali → needs_self_check; self-check gagal mereset jadwal ke 1 hari", async () => {
    await createProvider();
    const seeded = await seedRoadmap();
    const today = todayLocal();
    const [c1] = seeded.conceptIds;
    if (!c1) {
      expect.unreachable();
      return;
    }
    const reviewId = await insertReviewItem({
      conceptId: c1,
      dueAt: today,
      intervalDays: 7,
      reps: 2,
      prompt: "Pertanyaan uji",
      rubric: "Rubrik khusus satu",
      referenceAnswer: "Jawaban acuan khusus.",
    });
    mockAiResponses(["rusak", "rusak juga"]);

    await fetchToday();
    const pending = await postResults("recall", {
      reviewItemId: reviewId,
      answer: "Jawaban pemilik.",
    });
    expect(pending).toMatchObject({
      status: "needs_self_check",
      kind: "recall",
      score: null,
      passed: null,
      feedback: null,
      sessionCompleted: false,
    });
    expect(pending.rubric).toEqual([
      "Rubrik khusus satu",
      "Jawaban acuan: Jawaban acuan khusus.",
    ]);

    const pendingRow = await env.DB.prepare(
      "SELECT score, passed FROM session_answers WHERE id = ?"
    )
      .bind(pending.answerId)
      .first<Record<string, unknown>>();
    expect(pendingRow).toEqual({ score: null, passed: null });
    const beforeCheck = await env.DB.prepare(
      "SELECT interval_days, due_at, reps, lapses FROM review_items WHERE id = ?"
    )
      .bind(reviewId)
      .first<Record<string, unknown>>();
    expect(beforeCheck).toEqual({
      interval_days: 7,
      due_at: today,
      reps: 2,
      lapses: 0,
    });

    const selfChecked = await postResults("self-check", {
      answerId: pending.answerId,
      passed: false,
    });
    expect(selfChecked).toMatchObject({
      status: "self_checked",
      kind: "recall",
      score: null,
      passed: false,
      feedback: "Dinilai lewat self-check oleh pemilik.",
      referenceAnswer: "Jawaban acuan khusus.",
      schedule: { intervalDays: 1, dueAt: addDaysToLocalDate(today, 1) },
      sessionCompleted: false,
    });

    const afterCheck = await env.DB.prepare(
      "SELECT interval_days, due_at, reps, lapses, last_score, last_result FROM review_items WHERE id = ?"
    )
      .bind(reviewId)
      .first<Record<string, unknown>>();
    expect(afterCheck).toEqual({
      interval_days: 1,
      due_at: addDaysToLocalDate(today, 1),
      reps: 0,
      lapses: 1,
      last_score: null,
      last_result: "fail",
    });
    const answerRow = await env.DB.prepare(
      "SELECT score, passed, feedback FROM session_answers WHERE id = ?"
    )
      .bind(pending.answerId)
      .first<Record<string, unknown>>();
    expect(answerRow).toEqual({
      score: null,
      passed: 0,
      feedback: "Dinilai lewat self-check oleh pemilik.",
    });

    const again = await postJson("self-check", {
      answerId: pending.answerId,
      passed: true,
    });
    expect(again.status).toBe(409);
    expect(
      ((await again.json()) as { error: { code: string } }).error.code
    ).toBe("already_graded");
  });

  it("teach-back: AI gagal → self-check lulus → konsep mastered, review terjadwal, konsep berikutnya terbuka", async () => {
    await createProvider();
    const seeded = await seedRoadmap();
    const today = todayLocal();
    const [c1, c2, c3] = seeded.conceptIds;
    if (!(c1 && c2 && c3)) {
      expect.unreachable();
      return;
    }
    mockAiResponses(["rusak", "rusak lagi"]);

    await fetchToday();
    const pending = await postResults("teach-back", {
      answer: "Penjelasan pemilik.",
    });
    expect(pending).toMatchObject({
      status: "needs_self_check",
      kind: "teach_back",
      score: null,
      passed: null,
      sessionCompleted: false,
    });
    expect(pending.rubric).toEqual([
      "Menjelaskan konsep satu",
      "Memberi contoh satu",
    ]);

    const selfChecked = await postResults("self-check", {
      answerId: pending.answerId,
      passed: true,
    });
    expect(selfChecked).toMatchObject({
      status: "self_checked",
      kind: "teach_back",
      score: null,
      passed: true,
      conceptStatus: "mastered",
      sessionCompleted: true,
      schedule: { intervalDays: 1, dueAt: addDaysToLocalDate(today, 1) },
    });

    const concepts = await env.DB.prepare(
      "SELECT id, status FROM concepts ORDER BY position ASC"
    ).all<{ id: string; status: string }>();
    expect(concepts.results).toEqual([
      { id: c1, status: "mastered" },
      { id: c2, status: "available" },
      { id: c3, status: "locked" },
    ]);
    const review = await env.DB.prepare(
      "SELECT concept_id, due_at, reference_answer, last_score FROM review_items"
    ).first<Record<string, unknown>>();
    expect(review).toEqual({
      concept_id: c1,
      due_at: addDaysToLocalDate(today, 1),
      reference_answer: "Menjelaskan konsep satu; Memberi contoh satu",
      last_score: null,
    });
    const session = await env.DB.prepare("SELECT status FROM sessions").first<{
      status: string;
    }>();
    expect(session?.status).toBe("completed");
  });

  it("budget habis saat menjawab: AI tidak dipanggil, jawaban tersimpan, self-check tetap bisa", async () => {
    await createProvider();
    const seeded = await seedRoadmap();
    const today = todayLocal();
    const [c1] = seeded.conceptIds;
    if (!c1) {
      expect.unreachable();
      return;
    }
    const reviewId = await insertReviewItem({
      conceptId: c1,
      dueAt: today,
      prompt: "Pertanyaan uji",
    });
    await env.DB.prepare(
      "UPDATE settings SET value = '0.00001' WHERE key = 'budget_cap_usd'"
    ).run();
    await env.DB.prepare(
      "INSERT INTO usage_records (id, purpose, provider_id, model, tokens_in, tokens_out, cost_micros, estimated, created_at) VALUES (?, 'chat', NULL, 'm', 10, 0, 10, 0, ?)"
    )
      .bind(crypto.randomUUID(), new Date().toISOString())
      .run();

    await fetchToday();
    const spy = vi.spyOn(globalThis, "fetch");
    const pending = await postResults("recall", {
      reviewItemId: reviewId,
      answer: "Jawaban saat budget habis.",
    });
    expect(pending.status).toBe("needs_self_check");
    expect(spy).not.toHaveBeenCalled();

    const usageCount = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM usage_records"
    ).first<{ total: number }>();
    expect(usageCount?.total).toBe(1);

    const selfChecked = await postResults("self-check", {
      answerId: pending.answerId,
      passed: true,
    });
    expect(selfChecked.status).toBe("self_checked");
    expect(selfChecked.passed).toBe(true);
    expect(selfChecked.schedule?.intervalDays).toBe(3);
  });
});

describe("sesi tanpa konsep baru & validasi", () => {
  it("sesi hanya berisi review due: selesai otomatis setelah semua recall dijawab", async () => {
    await createProvider();
    const seeded = await seedRoadmap(["mastered"]);
    const today = todayLocal();
    const [c1] = seeded.conceptIds;
    if (!c1) {
      expect.unreachable();
      return;
    }
    const reviewId = await insertReviewItem({
      conceptId: c1,
      dueAt: today,
      prompt: "Review terakhir",
    });
    mockAiResponses([gradeJson(4, "Mantap.", "Acuan review.")]);

    const todayData = await fetchToday();
    expect(todayData.session.concept).toBeNull();
    expect(todayData.session.teachBackPrompt).toBeNull();
    expect(todayData.session.recall).toHaveLength(1);
    expect(todayData.progress).toEqual({ mastered: 1, total: 1 });

    const result = await postResults("recall", {
      reviewItemId: reviewId,
      answer: "Jawaban review terakhir.",
    });
    expect(result.status).toBe("graded");
    expect(result.sessionCompleted).toBe(true);

    const after = await fetchToday();
    expect(after.session.status).toBe("completed");

    const teach = await postJson("teach-back", { answer: "Tidak relevan." });
    expect(teach.status).toBe(409);
    expect(
      ((await teach.json()) as { error: { code: string } }).error.code
    ).toBe("session_completed");
  });

  it("menolak body tidak valid, item review asing, dan answerId yang tidak ada", async () => {
    const seeded = await seedRoadmap();
    const today = todayLocal();
    const [c1] = seeded.conceptIds;
    if (!c1) {
      expect.unreachable();
      return;
    }
    await insertReviewItem({
      conceptId: c1,
      dueAt: today,
      prompt: "Pertanyaan sesi",
    });
    await fetchToday();

    const badRecall = await postJson("recall", {
      reviewItemId: seeded.conceptIds[0],
      answer: "   ",
    });
    expect(badRecall.status).toBe(400);
    expect(
      ((await badRecall.json()) as { error: { code: string } }).error.code
    ).toBe("validation_error");

    const foreignItem = await postJson("recall", {
      reviewItemId: "item-asing",
      answer: "Jawaban.",
    });
    expect(foreignItem.status).toBe(400);
    expect(
      ((await foreignItem.json()) as { error: { code: string } }).error.code
    ).toBe("invalid_review_item");

    const emptyTeachBack = await postJson("teach-back", { answer: "" });
    expect(emptyTeachBack.status).toBe(400);

    const unknownAnswer = await postJson("self-check", {
      answerId: "tidak-ada",
      passed: true,
    });
    expect(unknownAnswer.status).toBe(404);
    expect(
      ((await unknownAnswer.json()) as { error: { code: string } }).error.code
    ).toBe("answer_not_found");
  });
});
