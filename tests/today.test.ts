import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConceptStatus } from "../src/shared/roadmap";
import type {
  AnswerResultDto,
  QuickCheckResultDto,
  TodayLessonDto,
  TodayResponse,
  TodayRoadmapDto,
} from "../src/shared/session";
import { addDaysToLocalDate } from "../src/worker/lib/review";
import { toLocalDateString } from "../src/worker/services/budget";
import { resetDatabase } from "./reset-db";

const API = "http://example.com/api";
const TZ = "Asia/Jakarta";

const LESSON = {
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
  warmup_prediction: null,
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
  sources: [],
};

const RECAP_TASK = {
  recap:
    "Ringkasan baru: ingat input, langkah utama, dan pemeriksaan output konsep satu.",
  application_task: {
    prompt: "Tugas aplikasi baru: terapkan konsep satu pada kasus lain.",
    rubric: ["Menentukan input baru", "Memeriksa output baru"],
    reference_answer: "Gunakan langkah konsep satu pada kasus baru.",
  },
};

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
  overrides: Partial<{
    explanation: string;
    next_step: string;
    reference_answer: string;
    what_right: string;
    what_wrong: string;
  }> = {}
): string {
  return JSON.stringify({
    score,
    what_right: overrides.what_right ?? "Kamu sudah menyebut inti konsep.",
    what_wrong: overrides.what_wrong ?? "Contoh masih kurang spesifik.",
    explanation:
      overrides.explanation ??
      "Konsep satu menghubungkan input dengan output yang diperiksa.",
    reference_answer:
      overrides.reference_answer ??
      "Tentukan input, jalankan langkah, periksa output.",
    next_step:
      overrides.next_step ??
      "Jelaskan ulang dari sudut contoh nyata yang berbeda.",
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
        "INSERT INTO concepts (id, roadmap_id, title, objective, why, mastery_criteria, position, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(
        conceptId,
        roadmapId,
        titles[index] ?? `Konsep ${index + 1}`,
        `Tujuan terukur konsep ${index + 1}.`,
        `Alasan konsep ${index + 1} penting.`,
        JSON.stringify(criteria[index] ?? ["Kriteria umum"]),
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

interface InsertReviewInput {
  conceptId: string;
  dueAt: string;
  intervalDays?: number;
  kind?: "recall" | "application";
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
    "INSERT INTO review_items (id, concept_id, prompt, rubric, reference_answer, due_at, interval_days, reps, lapses, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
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
      input.kind ?? "recall",
      now,
      now
    )
    .run();
  return id;
}

async function insertCachedLesson(conceptId: string): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO concept_lessons (concept_id, content, is_fallback, needs_regeneration, variant, created_at, updated_at) VALUES (?, ?, 0, 0, 0, ?, ?)"
  )
    .bind(conceptId, JSON.stringify(LESSON), now, now)
    .run();
}

async function rollSessionsBack(goalId: string): Promise<void> {
  await env.DB.prepare(
    "UPDATE sessions SET local_date = '2000-01-01', status = 'completed' WHERE goal_id = ?"
  )
    .bind(goalId)
    .run();
}

function getToday() {
  return SELF.fetch(`${API}/today`);
}

type SingleToday = TodayRoadmapDto & { localDate: string };

async function fetchToday(): Promise<SingleToday> {
  const res = await getToday();
  expect(res.status).toBe(200);
  const body = (await res.json()) as TodayResponse;
  expect(body.roadmaps).toHaveLength(1);
  const [first] = body.roadmaps;
  if (!first) {
    expect.unreachable();
  }
  return { ...first, localDate: body.localDate };
}

async function fetchLesson(): Promise<TodayLessonDto> {
  const res = await SELF.fetch(`${API}/today/lesson`);
  expect(res.status).toBe(200);
  return (await res.json()) as TodayLessonDto;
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
  expect(res.status, await res.clone().text()).toBe(200);
  return (await res.json()) as AnswerResultDto;
}

function postQuickCheck(body: unknown): Promise<QuickCheckResultDto> {
  return postResults("quick-check", body).then(
    (value) => value as unknown as QuickCheckResultDto
  );
}

describe("GET /api/today & sesi lazy", () => {
  it("tanpa roadmap mengembalikan 404 roadmap_not_found", async () => {
    const res = await getToday();
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "roadmap_not_found"
    );
  });

  it("membuat sesi lazy, menginterleave review due berjenis, dan memilih konsep berikutnya", async () => {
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
      kind: "recall",
    });
    const a2 = await insertReviewItem({
      conceptId: c1,
      dueAt: today,
      prompt: "A2",
      kind: "recall",
    });
    const b1 = await insertReviewItem({
      conceptId: c2,
      dueAt: today,
      prompt: "B1",
      kind: "application",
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
    expect(first.session.recall.map((item) => item.kind)).toEqual([
      "recall",
      "application",
      "recall",
    ]);
    expect(first.session.concept).toMatchObject({
      id: c1,
      title: "Konsep Satu",
      objective: "Tujuan terukur konsep 1.",
      status: "learning",
    });
    expect(first.session.conceptStage).toBe("lesson");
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

describe("belajar dulu, baru diuji: quick check → teach-back → aplikasi", () => {
  it("quick check tanpa skor, teach-back/application dengan retry, mastery hanya setelah dua gerbang lulus", async () => {
    await createProvider();
    const seeded = await seedRoadmap();
    const today = todayLocal();
    const [c1, c2, c3] = seeded.conceptIds;
    if (!(c1 && c2 && c3)) {
      expect.unreachable();
      return;
    }
    const calls = mockAiResponses([
      JSON.stringify(LESSON),
      gradeJson(2, {
        explanation: "Re-teach sudut berbeda: mulai dari contoh output salah.",
        next_step: "Jelaskan ulang memakai analogi mesin input→proses→output.",
      }),
      gradeJson(3),
      gradeJson(2),
      gradeJson(4),
    ]);

    const todayData = await fetchToday();
    expect(todayData.session.conceptStage).toBe("lesson");

    const lesson = await fetchLesson();
    expect(lesson.mode).toBe("full");
    expect(lesson.lesson.workedExample.code).toContain("satu(input)");
    expect(lesson.lesson.commonMistakes).toHaveLength(1);
    expect(lesson.lesson.quickCheck).toHaveLength(1);
    expect(lesson.lesson.quickCheck[0]).not.toHaveProperty("correct_index");

    const wrongQuick = await postQuickCheck({
      questionIndex: 0,
      optionIndex: 1,
    });
    expect(wrongQuick).toEqual({
      correct: false,
      correctIndex: 0,
      explanation: "Langkah pertama adalah menentukan input yang diberikan.",
    });
    const rightQuick = await postQuickCheck({
      questionIndex: 0,
      optionIndex: 0,
    });
    expect(rightQuick.correct).toBe(true);
    const answerRowsAfterQuick = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM session_answers"
    ).first<{ total: number }>();
    expect(answerRowsAfterQuick?.total).toBe(0);

    const teachFail = await postResults("teach-back", {
      answer: "Konsep satu itu proses.",
    });
    expect(teachFail).toMatchObject({
      kind: "teach_back",
      score: 2,
      passed: false,
      retryAllowed: true,
      sessionCompleted: false,
      conceptStatus: "learning",
      attemptsUsed: 1,
      maxAttempts: 2,
    });
    expect(teachFail.feedbackDetail).toMatchObject({
      whatRight: "Kamu sudah menyebut inti konsep.",
      whatWrong: "Contoh masih kurang spesifik.",
      explanation: "Re-teach sudut berbeda: mulai dari contoh output salah.",
      nextStep: "Jelaskan ulang memakai analogi mesin input→proses→output.",
    });
    expect(
      (
        await env.DB.prepare(
          "SELECT COUNT(*) AS total FROM review_items"
        ).first<{ total: number }>()
      )?.total
    ).toBe(0);

    const teachPass = await postResults("teach-back", {
      answer: "Konsep satu menghubungkan input ke output lewat langkah kedua.",
    });
    expect(teachPass).toMatchObject({
      kind: "teach_back",
      score: 3,
      passed: true,
      retryAllowed: false,
      sessionCompleted: false,
      conceptStatus: "learning",
      attemptsUsed: 2,
    });
    const afterTeach = await env.DB.prepare(
      "SELECT status, teach_back_passed FROM concepts WHERE id = ?"
    )
      .bind(c1)
      .first<{ status: string; teach_back_passed: number }>();
    expect(afterTeach).toEqual({ status: "learning", teach_back_passed: 1 });
    expect((await fetchToday()).session.conceptStage).toBe("application");

    const appFail = await postResults("application", {
      answer: "Saya terapkan konsep satu.",
    });
    expect(appFail).toMatchObject({
      kind: "application",
      score: 2,
      passed: false,
      retryAllowed: true,
      sessionCompleted: false,
      conceptStatus: "learning",
      attemptsUsed: 1,
      maxAttempts: 2,
    });
    expect(
      (
        await env.DB.prepare("SELECT status FROM concepts WHERE id = ?")
          .bind(c1)
          .first<{ status: string }>()
      )?.status
    ).toBe("learning");

    const appPass = await postResults("application", {
      answer: "Input X diproses dengan langkah konsep satu menjadi output Y.",
    });
    expect(appPass).toMatchObject({
      kind: "application",
      score: 4,
      passed: true,
      retryAllowed: false,
      sessionCompleted: true,
      conceptStatus: "mastered",
      schedule: { intervalDays: 1, dueAt: addDaysToLocalDate(today, 1) },
      attemptsUsed: 2,
      maxAttempts: 2,
    });

    const concepts = await env.DB.prepare(
      "SELECT id, status FROM concepts ORDER BY position ASC"
    ).all<{ id: string; status: string }>();
    expect(concepts.results).toEqual([
      { id: c1, status: "mastered" },
      { id: c2, status: "available" },
      { id: c3, status: "locked" },
    ]);

    const reviewItems = await env.DB.prepare(
      "SELECT concept_id, kind, due_at, interval_days, reps, lapses, last_score, last_result, prompt, rubric, reference_answer FROM review_items"
    ).all<Record<string, unknown>>();
    expect(reviewItems.results).toEqual([
      {
        concept_id: c1,
        kind: "recall",
        due_at: addDaysToLocalDate(today, 1),
        interval_days: 1,
        reps: 0,
        lapses: 0,
        last_score: null,
        last_result: null,
        prompt: LESSON.teach_back_prompt,
        rubric: LESSON.teach_back_rubric.join("; "),
        reference_answer: "",
      },
    ]);

    const session = await env.DB.prepare("SELECT status FROM sessions").first<{
      status: string;
    }>();
    expect(session?.status).toBe("completed");
    const usage = await env.DB.prepare(
      "SELECT purpose, COUNT(*) AS total FROM usage_records GROUP BY purpose ORDER BY purpose"
    ).all<{ purpose: string; total: number }>();
    expect(
      usage.results.map((row) => ({ ...row, total: Number(row.total) }))
    ).toEqual([
      { purpose: "feedback", total: 4 },
      { purpose: "lesson", total: 1 },
    ]);
    expect(calls).toHaveLength(5);
    const feedbackRow = await env.DB.prepare(
      "SELECT feedback_detail FROM session_answers WHERE kind = 'application' AND passed = 1"
    ).first<{ feedback_detail: string }>();
    expect(JSON.parse(feedbackRow?.feedback_detail ?? "{}")).toMatchObject({
      explanation:
        "Konsep satu menghubungkan input dengan output yang diperiksa.",
      nextStep: "Jelaskan ulang dari sudut contoh nyata yang berbeda.",
    });

    const afterDone = await fetchToday();
    expect(afterDone.session.status).toBe("completed");
    expect(afterDone.session.conceptStage).toBeNull();
    expect(afterDone.progress).toEqual({ mastered: 1, total: 3 });
  });

  it("teach-back gagal dua kali: sesi selesai, learning, besok lesson varian sudut baru", async () => {
    await createProvider();
    const seeded = await seedRoadmap();
    const [c1] = seeded.conceptIds;
    if (!c1) {
      expect.unreachable();
      return;
    }
    const calls = mockAiResponses([
      JSON.stringify(LESSON),
      gradeJson(2),
      gradeJson(1),
      JSON.stringify({
        ...LESSON,
        explanation: `${LESSON.explanation} Versi sudut baru dengan analogi berbeda.`,
      }),
    ]);

    await fetchToday();
    await fetchLesson();
    const firstFail = await postResults("teach-back", {
      answer: "Percobaan satu.",
    });
    expect(firstFail.retryAllowed).toBe(true);
    const secondFail = await postResults("teach-back", {
      answer: "Percobaan dua.",
    });
    expect(secondFail).toMatchObject({
      passed: false,
      retryAllowed: false,
      sessionCompleted: true,
      conceptStatus: "learning",
      attemptsUsed: 2,
    });
    const concept = await env.DB.prepare(
      "SELECT status, teach_back_passed, lesson_variant FROM concepts WHERE id = ?"
    )
      .bind(c1)
      .first<Record<string, unknown>>();
    expect(concept).toEqual({
      status: "learning",
      teach_back_passed: 0,
      lesson_variant: 1,
    });
    const lessonRow = await env.DB.prepare(
      "SELECT needs_regeneration, variant FROM concept_lessons WHERE concept_id = ?"
    )
      .bind(c1)
      .first<Record<string, unknown>>();
    expect(lessonRow).toEqual({ needs_regeneration: 1, variant: 0 });
    expect(
      (
        await env.DB.prepare(
          "SELECT COUNT(*) AS total FROM review_items"
        ).first<{ total: number }>()
      )?.total
    ).toBe(0);
    expect(
      (
        await env.DB.prepare("SELECT status FROM sessions").first<{
          status: string;
        }>()
      )?.status
    ).toBe("completed");

    await rollSessionsBack(seeded.goalId);
    const nextDay = await fetchToday();
    expect(nextDay.session.conceptStage).toBe("lesson");
    const nextLesson = await fetchLesson();
    expect(nextLesson.mode).toBe("full");
    expect(nextLesson.lesson.isFallback).toBe(false);
    expect(nextLesson.lesson.explanation).toContain("sudut baru");
    expect(calls.at(-1)?.body.messages).toBeDefined();
    const lastCall = calls.at(-1);
    const regenerationMessages = (lastCall?.body.messages ?? []) as Array<{
      content: string;
    }>;
    const [, regenerationMessage] = regenerationMessages;
    expect(regenerationMessage?.content).toContain(
      "variasi sudut penjelasan ke-2"
    );
    const regenerated = await env.DB.prepare(
      "SELECT needs_regeneration, variant FROM concept_lessons WHERE concept_id = ?"
    )
      .bind(c1)
      .first<Record<string, unknown>>();
    expect(regenerated).toEqual({ needs_regeneration: 0, variant: 1 });
  });

  it("hanya aplikasi gagal: bukti teach-back disimpan; besok ringkasan + tugas baru, berulang sampai lulus", async () => {
    await createProvider();
    const seeded = await seedRoadmap();
    const today = todayLocal();
    const [c1] = seeded.conceptIds;
    if (!c1) {
      expect.unreachable();
      return;
    }
    const calls = mockAiResponses([
      JSON.stringify(LESSON),
      gradeJson(3),
      gradeJson(2),
      gradeJson(2),
      JSON.stringify(RECAP_TASK),
      gradeJson(4),
    ]);

    await fetchToday();
    await fetchLesson();
    expect(
      (await postResults("teach-back", { answer: "Teach-back lulus." })).passed
    ).toBe(true);
    expect(
      (await postResults("application", { answer: "Aplikasi gagal satu." }))
        .retryAllowed
    ).toBe(true);
    const appSecondFail = await postResults("application", {
      answer: "Aplikasi gagal dua.",
    });
    expect(appSecondFail).toMatchObject({
      passed: false,
      sessionCompleted: true,
      conceptStatus: "learning",
      retryAllowed: false,
    });
    const conceptAfterFail = await env.DB.prepare(
      "SELECT status, teach_back_passed FROM concepts WHERE id = ?"
    )
      .bind(c1)
      .first<Record<string, unknown>>();
    expect(conceptAfterFail).toEqual({
      status: "learning",
      teach_back_passed: 1,
    });
    expect(
      (
        await env.DB.prepare(
          "SELECT COUNT(*) AS total FROM review_items"
        ).first<{ total: number }>()
      )?.total
    ).toBe(0);

    await rollSessionsBack(seeded.goalId);
    const nextDay = await fetchToday();
    expect(nextDay.session.conceptStage).toBe("application_only");
    const lesson = await fetchLesson();
    expect(lesson.mode).toBe("application_only");
    expect(lesson.recap).toContain("Ringkasan baru");
    expect(lesson.applicationTask.prompt).toContain("Tugas aplikasi baru");
    expect(lesson.applicationTask.prompt).not.toBe(
      LESSON.application_task.prompt
    );
    expect(calls).toHaveLength(5);
    const sessionContent = await env.DB.prepare(
      "SELECT content FROM sessions WHERE local_date = ?"
    )
      .bind(today)
      .first<{ content: string }>();
    expect(sessionContent?.content).toContain("Tugas aplikasi baru");

    const finalPass = await postResults("application", {
      answer: "Menerapkan tugas aplikasi baru dengan benar.",
    });
    expect(finalPass).toMatchObject({
      passed: true,
      sessionCompleted: true,
      conceptStatus: "mastered",
      schedule: { intervalDays: 1, dueAt: addDaysToLocalDate(today, 1) },
    });
    const review = await env.DB.prepare(
      "SELECT kind, interval_days, due_at FROM review_items WHERE concept_id = ?"
    )
      .bind(c1)
      .first<Record<string, unknown>>();
    expect(review).toEqual({
      kind: "recall",
      interval_days: 1,
      due_at: addDaysToLocalDate(today, 1),
    });
    expect(calls).toHaveLength(6);
  });

  it("AI gagal menilai → self-check tetap menuntut kedua gerbang mastery", async () => {
    await createProvider();
    const seeded = await seedRoadmap();
    const [c1] = seeded.conceptIds;
    if (!c1) {
      expect.unreachable();
      return;
    }
    const calls = mockAiResponses([
      JSON.stringify(LESSON),
      "rusak",
      "rusak lagi",
      "rusak",
      "rusak lagi",
    ]);

    await fetchToday();
    await fetchLesson();

    const teachPending = await postResults("teach-back", {
      answer: "Jawaban teach-back saat AI gagal.",
    });
    expect(teachPending).toMatchObject({
      status: "needs_self_check",
      kind: "teach_back",
      attemptsUsed: 1,
      maxAttempts: 2,
    });
    const teachSelfPass = await postResults("self-check", {
      answerId: teachPending.answerId,
      passed: true,
    });
    expect(teachSelfPass).toMatchObject({
      status: "self_checked",
      passed: true,
      sessionCompleted: false,
      conceptStatus: "learning",
    });
    expect(
      await env.DB.prepare(
        "SELECT status, teach_back_passed FROM concepts WHERE id = ?"
      )
        .bind(c1)
        .first<Record<string, unknown>>()
    ).toEqual({ status: "learning", teach_back_passed: 1 });

    const appPending = await postResults("application", {
      answer: "Jawaban aplikasi saat AI gagal.",
    });
    expect(appPending).toMatchObject({
      status: "needs_self_check",
      kind: "application",
      attemptsUsed: 1,
    });
    const appSelfPass = await postResults("self-check", {
      answerId: appPending.answerId,
      passed: true,
    });
    expect(appSelfPass).toMatchObject({
      status: "self_checked",
      passed: true,
      sessionCompleted: true,
      conceptStatus: "mastered",
      schedule: { intervalDays: 1 },
    });
    expect(
      (
        await env.DB.prepare("SELECT status FROM concepts WHERE id = ?")
          .bind(c1)
          .first<{ status: string }>()
      )?.status
    ).toBe("mastered");
    expect(calls).toHaveLength(5);
  });
});

describe("review berkala: rotasi jenis dan reset gagal", () => {
  it("recall H+1 lulus naik ke application 3 hari; gagal mereset ke recall 1 hari", async () => {
    await createProvider();
    const seeded = await seedRoadmap(["mastered", "mastered", "mastered"]);
    const today = todayLocal();
    const [c1] = seeded.conceptIds;
    if (!c1) {
      expect.unreachable();
      return;
    }
    await insertCachedLesson(c1);
    await insertReviewItem({
      conceptId: c1,
      dueAt: today,
      intervalDays: 1,
      kind: "recall",
      prompt: LESSON.teach_back_prompt,
      rubric: LESSON.teach_back_rubric.join("; "),
      referenceAnswer: "",
    });
    const calls = mockAiResponses([gradeJson(4), gradeJson(2)]);

    const firstDay = await fetchToday();
    expect(firstDay.session.recall).toHaveLength(1);
    expect(firstDay.session.recall[0]?.kind).toBe("recall");
    const passResult = await postResults("recall", {
      reviewItemId: firstDay.session.recall[0]?.reviewItemId,
      answer: "Jawaban recall benar.",
    });
    expect(passResult).toMatchObject({
      kind: "recall",
      passed: true,
      schedule: { intervalDays: 3, dueAt: addDaysToLocalDate(today, 3) },
      retryAllowed: false,
    });
    expect(passResult.feedbackDetail).toMatchObject({
      whatRight: "Kamu sudah menyebut inti konsep.",
      explanation:
        "Konsep satu menghubungkan input dengan output yang diperiksa.",
    });
    const afterPass = await env.DB.prepare(
      "SELECT kind, interval_days, due_at, reps, prompt, rubric, reference_answer FROM review_items"
    ).first<Record<string, unknown>>();
    expect(afterPass).toEqual({
      kind: "application",
      interval_days: 3,
      due_at: addDaysToLocalDate(today, 3),
      reps: 1,
      prompt: LESSON.review_application_prompt,
      rubric: LESSON.application_task.rubric.join("; "),
      reference_answer: LESSON.application_task.reference_answer,
    });

    await rollSessionsBack(seeded.goalId);
    await env.DB.prepare("UPDATE review_items SET due_at = ?")
      .bind(today)
      .run();
    const secondDay = await fetchToday();
    expect(secondDay.session.recall).toHaveLength(1);
    expect(secondDay.session.recall[0]?.kind).toBe("application");
    expect(secondDay.session.recall[0]?.prompt).toBe(
      LESSON.review_application_prompt
    );
    const failResult = await postResults("recall", {
      reviewItemId: secondDay.session.recall[0]?.reviewItemId,
      answer: "Jawaban aplikasi review masih salah.",
    });
    expect(failResult).toMatchObject({
      kind: "application",
      passed: false,
      retryAllowed: false,
      schedule: { intervalDays: 1, dueAt: addDaysToLocalDate(today, 1) },
      sessionCompleted: true,
    });
    const afterFail = await env.DB.prepare(
      "SELECT kind, interval_days, due_at, reps, lapses, last_result, prompt FROM review_items"
    ).first<Record<string, unknown>>();
    expect(afterFail).toEqual({
      kind: "recall",
      interval_days: 1,
      due_at: addDaysToLocalDate(today, 1),
      reps: 0,
      lapses: 1,
      last_result: "fail",
      prompt: LESSON.teach_back_prompt,
    });
    expect(calls).toHaveLength(2);
  });

  it("review AI gagal → self-check gagal mereset jadwal 1 hari tanpa retry langsung", async () => {
    await createProvider();
    const seeded = await seedRoadmap(["mastered", "mastered", "mastered"]);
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
      kind: "recall",
      prompt: "Pertanyaan uji",
      rubric: "Rubrik khusus satu",
      referenceAnswer: "Jawaban acuan khusus.",
    });
    mockAiResponses(["rusak", "rusak lagi"]);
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
      sessionCompleted: false,
    });
    expect(pending.rubric).toEqual([
      "Rubrik khusus satu",
      "Jawaban acuan: Jawaban acuan khusus.",
    ]);
    const selfChecked = await postResults("self-check", {
      answerId: pending.answerId,
      passed: false,
    });
    expect(selfChecked).toMatchObject({
      status: "self_checked",
      passed: false,
      retryAllowed: false,
      schedule: { intervalDays: 1, dueAt: addDaysToLocalDate(today, 1) },
      sessionCompleted: true,
    });
    const row = await env.DB.prepare(
      "SELECT interval_days, due_at, reps, lapses, last_score, last_result FROM review_items WHERE id = ?"
    )
      .bind(reviewId)
      .first<Record<string, unknown>>();
    expect(row).toEqual({
      interval_days: 1,
      due_at: addDaysToLocalDate(today, 1),
      reps: 0,
      lapses: 1,
      last_score: null,
      last_result: "fail",
    });
  });
});
