import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoadmapDto, RoadmapListDto } from "../src/shared/roadmap";
import type {
  AnswerResultDto,
  QuickCheckResultDto,
  TodayLessonDto,
  TodayResponse,
} from "../src/shared/session";
import { toLocalDateString } from "../src/worker/services/budget";
import { resetDatabase } from "./reset-db";

const API = "http://example.com/api";
const TZ = "Asia/Jakarta";

const LESSON = {
  objective: "Menjelaskan konsep satu dan menerapkannya pada contoh.",
  explanation: "Konsep satu menghubungkan input dengan output yang diperiksa.",
  worked_example: {
    title: "Contoh benar konsep satu",
    steps: ["Tentukan input.", "Jalankan langkah.", "Periksa output."],
    code: "const hasil = satu(input);",
    output: "output sesuai",
  },
  common_mistakes: [
    {
      mistake: "Melewati langkah kedua",
      correction: "Selalu jalankan langkah kedua.",
    },
  ],
  warmup_prediction: null,
  quick_check: [
    {
      question: "Apa langkah pertama?",
      options: ["Menentukan input", "Menghapus output", "Melewati proses"],
      correct_index: 0,
      explanation: "Langkah pertama menentukan input.",
    },
  ],
  teach_back_prompt: "Jelaskan konsep satu dengan kata-katamu sendiri.",
  teach_back_rubric: ["Menyebut input dan output", "Menjelaskan urutan"],
  application_task: {
    prompt: "Terapkan konsep satu pada kasus baru.",
    rubric: ["Menentukan input", "Memeriksa output"],
    reference_answer: "Tentukan input, jalankan langkah, periksa output.",
  },
  review_application_prompt: "Terapkan konsep satu pada situasi berbeda.",
  sources: [],
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function chatCompletion(text: string): Response {
  return jsonResponse({
    choices: [{ message: { content: text } }],
    usage: { prompt_tokens: 300, completion_tokens: 100 },
  });
}

function gradeJson(score: number): string {
  return JSON.stringify({
    score,
    what_right: "Sudah menyebut inti konsep.",
    what_wrong: "Contoh belum spesifik.",
    explanation: "Konsep satu menghubungkan input dengan output.",
    reference_answer: "Tentukan input, jalankan langkah, periksa output.",
    next_step: "Lanjut ke tugas aplikasi.",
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

function mockAiResponses(responses: string[]): void {
  vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
    const url = resolveUrl(input);
    if (!url.startsWith("https://opencode.ai/")) {
      throw new Error(`fetch tak terduga: ${url}`);
    }
    const next = responses.shift();
    if (next === undefined) {
      throw new Error("Tidak ada respons AI mock tersisa");
    }
    return Promise.resolve(chatCompletion(next));
  });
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

const VALID_DRAFT = {
  goal_title: "Rust untuk Pemula",
  summary: "Roadmap tiga konsep dasar Rust.",
  concepts: [
    {
      title: "Variabel dan Mutability",
      objective: "Menulis variabel Rust dan menjelaskan mutability.",
      why: "Fondasi memahami aturan kepemilikan.",
      mastery_criteria: [
        "Menulis let mut",
        "Menjelaskan kenapa default immutable",
      ],
      prerequisites: [],
      sources: [],
    },
    {
      title: "Ownership Dasar",
      objective: "Menjelaskan perpindahan kepemilikan nilai.",
      why: "Inti keamanan memori Rust.",
      mastery_criteria: ["Menjelaskan move", "Membedakan copy dan clone"],
      prerequisites: [1],
      sources: [],
    },
    {
      title: "Borrowing",
      objective: "Menggunakan referensi immutable dan mutable.",
      why: "Agar data dipakai tanpa memindahkan kepemilikan.",
      mastery_criteria: ["Menulis referensi", "Membedakan &T dan &mut T"],
      prerequisites: [1, 2],
      sources: [],
    },
  ],
};

function postJson(path: string, body: unknown) {
  return SELF.fetch(`${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

interface Seeded {
  conceptIds: string[];
  goalId: string;
  roadmapId: string;
}

interface SeedOptions {
  createdAt?: string;
  outcome?: string;
  statuses?: Array<"available" | "learning" | "locked" | "mastered">;
  title?: string;
  titles?: string[];
}

async function seedRoadmap(options: SeedOptions = {}): Promise<Seeded> {
  const goalId = crypto.randomUUID();
  const roadmapId = crypto.randomUUID();
  const now = options.createdAt ?? new Date().toISOString();
  const statuses = options.statuses ?? ["available", "locked"];
  const titles =
    options.titles ?? statuses.map((_, index) => `Konsep ${index + 1}`);
  const conceptIds = statuses.map(() => crypto.randomUUID());
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      "INSERT INTO goals (id, title, outcome, level, minutes_per_day, days_per_week, status, created_at, updated_at) VALUES (?, ?, ?, 'pemula', 20, 5, 'active', ?, ?)"
    ).bind(
      goalId,
      options.title ?? "Goal Uji",
      options.outcome ?? "Menguasai konsep uji",
      now,
      now
    ),
    env.DB.prepare(
      "INSERT INTO roadmaps (id, goal_id, version, status, summary, approved_at, created_at) VALUES (?, ?, 1, 'active', 'Ringkasan roadmap uji.', ?, ?)"
    ).bind(roadmapId, goalId, now, now),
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
        JSON.stringify([`Kriteria ${index + 1}`]),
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

async function insertPendingProposal(
  roadmapId: string,
  patch: unknown = {
    operations: [
      { op: "update_concept", concept_id: "concept-id", title: "Baru" },
    ],
  }
): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO roadmap_proposals (id, roadmap_id, channel, patch, summary, status, created_at) VALUES (?, ?, 'app', ?, 'Usulan uji', 'pending', ?)"
  )
    .bind(id, roadmapId, JSON.stringify(patch), new Date().toISOString())
    .run();
  return id;
}

async function insertCachedLesson(
  conceptId: string,
  overrides: Partial<typeof LESSON> = {}
): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO concept_lessons (concept_id, content, is_fallback, needs_regeneration, variant, created_at, updated_at) VALUES (?, ?, 0, 0, 0, ?, ?)"
  )
    .bind(conceptId, JSON.stringify({ ...LESSON, ...overrides }), now, now)
    .run();
}

beforeEach(resetDatabase);
afterEach(() => vi.restoreAllMocks());

describe("multi-roadmap: batas 3 aktif & arsip manual", () => {
  it("menolak goal ke-4 tanpa memanggil AI, membebaskan slot setelah arsip, dan auto-select roadmap baru", async () => {
    const seeded = await Promise.all([
      seedRoadmap({ createdAt: "2026-12-20T00:00:00.000Z", title: "Goal A" }),
      seedRoadmap({ createdAt: "2026-12-21T00:00:00.000Z", title: "Goal B" }),
      seedRoadmap({ createdAt: "2026-12-22T00:00:00.000Z", title: "Goal C" }),
    ]);
    const [first, second] = seeded;
    if (!first) {
      expect.unreachable();
      return;
    }
    const archiveRes = await postJson(
      `/roadmaps/${first.roadmapId}/archive`,
      {}
    );
    expect(archiveRes.status).toBe(200);
    const archiveBody = (await archiveRes.json()) as {
      ok: boolean;
      selectedRoadmapId: string | null;
    };
    expect(archiveBody.ok).toBe(true);
    expect(archiveBody.selectedRoadmapId).toBe(seeded[2]?.roadmapId);

    // Isi lagi slot ke-3 agar penuh.
    await seedRoadmap({
      createdAt: "2026-12-23T00:00:00.000Z",
      title: "Goal D",
    });
    await createProvider();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const rejected = await postJson("/goals", {
      outcome: "Belajar Rust dari nol sampai bisa menulis CLI",
      level: "pemula",
    });
    expect(rejected.status).toBe(409);
    const rejectedBody = (await rejected.json()) as {
      error: { code: string; message: string };
    };
    expect(rejectedBody.error.code).toBe("active_roadmap_limit");
    expect(rejectedBody.error.message.toLowerCase()).toContain(
      "selesaikan atau arsipkan salah satu roadmap dulu"
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    const activeBefore = (
      await SELF.fetch(`${API}/roadmaps`)
    ).json() as Promise<RoadmapListDto>;
    const listBefore = await activeBefore;
    expect(listBefore.active).toHaveLength(3);
    expect(listBefore.finished).toHaveLength(1);

    // Arsipkan satu lagi supaya slot bebas.
    if (!second) {
      expect.unreachable();
      return;
    }
    const archiveSecond = await postJson(
      `/roadmaps/${second.roadmapId}/archive`,
      {}
    );
    expect(archiveSecond.status).toBe(200);

    fetchSpy.mockRestore();
    mockAiResponses([JSON.stringify(VALID_DRAFT)]);
    const created = await postJson("/goals", {
      outcome: "Belajar Rust dari nol sampai bisa menulis CLI",
      level: "pemula",
    });
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as {
      goal: { id: string; status: string; title: string };
      roadmap: RoadmapDto;
    };
    expect(createdBody.goal.status).toBe("active");
    expect(createdBody.roadmap.version).toBe(1);
    expect(createdBody.roadmap.finishedReason).toBeNull();

    const listAfter = (await (
      await SELF.fetch(`${API}/roadmaps`)
    ).json()) as RoadmapListDto;
    expect(listAfter.selectedRoadmapId).toBe(createdBody.roadmap.id);
    expect(listAfter.active).toHaveLength(3);
    expect(listAfter.finished.map((item) => item.roadmap.id).sort()).toEqual(
      [first.roadmapId, second.roadmapId].sort()
    );
    const archivedItem = listAfter.finished.find(
      (item) => item.roadmap.id === first.roadmapId
    );
    expect(archivedItem?.roadmap.finishedReason).toBe("manual");
    expect(archivedItem?.roadmap.status).toBe("archived");
    expect(archivedItem?.goal.status).toBe("archived");

    const selectedRoadmap = (await (
      await SELF.fetch(`${API}/roadmap`)
    ).json()) as { roadmap: RoadmapDto };
    expect(selectedRoadmap.roadmap.id).toBe(createdBody.roadmap.id);

    const exportBody = (await (await SELF.fetch(`${API}/export`)).json()) as {
      goals: Array<{ id: string; status: string }>;
      roadmaps: Array<{
        finished_reason: string | null;
        id: string;
        status: string;
      }>;
      settings: Record<string, string>;
    };
    expect(exportBody.goals).toHaveLength(5);
    const exportedArchived = exportBody.roadmaps.find(
      (roadmap) => roadmap.id === first.roadmapId
    );
    expect(exportedArchived).toMatchObject({
      status: "archived",
      finished_reason: "manual",
    });
    expect(exportBody.settings.selected_roadmap_id).toBe(
      createdBody.roadmap.id
    );
  });

  it("mengubah roadmap terpilih, memfilter proposal per roadmap, dan fallback ke roadmap aktif terbaru", async () => {
    const older = await seedRoadmap({
      createdAt: "2026-12-20T00:00:00.000Z",
      title: "Goal Lama",
    });
    const middle = await seedRoadmap({
      createdAt: "2026-12-21T00:00:00.000Z",
      title: "Goal Tengah",
    });
    const newest = await seedRoadmap({
      createdAt: "2026-12-22T00:00:00.000Z",
      title: "Goal Baru",
    });

    const initial = (await (
      await SELF.fetch(`${API}/roadmaps`)
    ).json()) as RoadmapListDto;
    expect(initial.selectedRoadmapId).toBe(newest.roadmapId);
    expect(initial.active.map((item) => item.goal.title)).toEqual([
      "Goal Baru",
      "Goal Tengah",
      "Goal Lama",
    ]);

    const select = await postJson(`/roadmaps/${older.roadmapId}/select`, {});
    expect(select.status).toBe(200);
    const selected = (await (await SELF.fetch(`${API}/roadmap`)).json()) as {
      roadmap: RoadmapDto;
    };
    expect(selected.roadmap.id).toBe(older.roadmapId);

    const explicit = (await (
      await SELF.fetch(`${API}/roadmap?roadmapId=${middle.roadmapId}`)
    ).json()) as { roadmap: RoadmapDto };
    expect(explicit.roadmap.id).toBe(middle.roadmapId);

    const missingSelect = await postJson(
      `/roadmaps/${crypto.randomUUID()}/select`,
      {}
    );
    expect(missingSelect.status).toBe(404);

    const missingRoadmap = await SELF.fetch(
      `${API}/roadmap?roadmapId=${crypto.randomUUID()}`
    );
    expect(missingRoadmap.status).toBe(404);

    const [olderConceptId] = older.conceptIds;
    const [middleConceptId] = middle.conceptIds;
    if (!(olderConceptId && middleConceptId)) {
      expect.unreachable();
      return;
    }
    await insertPendingProposal(older.roadmapId, {
      operations: [
        {
          op: "update_concept",
          concept_id: olderConceptId,
          title: "Judul Lama Diperbarui",
        },
      ],
    });
    await insertPendingProposal(middle.roadmapId, {
      operations: [
        {
          op: "update_concept",
          concept_id: middleConceptId,
          title: "Judul Tengah Diperbarui",
        },
      ],
    });
    const filtered = (await (
      await SELF.fetch(
        `${API}/roadmap/proposals?status=pending&roadmapId=${middle.roadmapId}`
      )
    ).json()) as { proposals: Array<{ roadmapId: string }> };
    expect(filtered.proposals).toHaveLength(1);
    expect(filtered.proposals[0]?.roadmapId).toBe(middle.roadmapId);

    // Arsipkan roadmap terpilih (older): fallback ke roadmap aktif terbaru.
    const archiveOlder = await postJson(
      `/roadmaps/${older.roadmapId}/archive`,
      {}
    );
    expect(archiveOlder.status).toBe(200);
    const afterArchive = (await (
      await SELF.fetch(`${API}/roadmaps`)
    ).json()) as RoadmapListDto;
    expect(afterArchive.selectedRoadmapId).toBe(newest.roadmapId);
    expect(afterArchive.active).toHaveLength(2);
    expect(afterArchive.finished).toHaveLength(1);

    const archiveAgain = await postJson(
      `/roadmaps/${older.roadmapId}/archive`,
      {}
    );
    expect(archiveAgain.status).toBe(409);

    await postJson(`/roadmaps/${newest.roadmapId}/archive`, {});
    await postJson(`/roadmaps/${middle.roadmapId}/archive`, {});
    const allArchived = (await (
      await SELF.fetch(`${API}/roadmaps`)
    ).json()) as RoadmapListDto;
    expect(allArchived.selectedRoadmapId).toBeNull();
    expect(allArchived.active).toEqual([]);
    expect(allArchived.finished).toHaveLength(3);
    expect((await SELF.fetch(`${API}/roadmap`)).status).toBe(404);
    expect((await SELF.fetch(`${API}/today`)).status).toBe(404);

    const exported = (await (await SELF.fetch(`${API}/export`)).json()) as {
      goals: unknown[];
      roadmaps: unknown[];
    };
    expect(exported.goals).toHaveLength(3);
    expect(exported.roadmaps).toHaveLength(3);
  });

  it("auto-reject proposal pending saat arsip dan menolak approve proposal roadmap non-aktif", async () => {
    const roadmap = await seedRoadmap({
      statuses: ["available", "locked"],
    });
    const [conceptId] = roadmap.conceptIds;
    if (!conceptId) {
      expect.unreachable();
      return;
    }
    const pendingId = await insertPendingProposal(roadmap.roadmapId, {
      operations: [
        {
          op: "update_concept",
          concept_id: conceptId,
          title: "Judul Baru",
        },
      ],
    });
    const archive = await postJson(
      `/roadmaps/${roadmap.roadmapId}/archive`,
      {}
    );
    expect(archive.status).toBe(200);
    const pendingRow = await env.DB.prepare(
      "SELECT status, resolved_at FROM roadmap_proposals WHERE id = ?"
    )
      .bind(pendingId)
      .first<{ resolved_at: string | null; status: string }>();
    expect(pendingRow?.status).toBe("rejected");
    expect(pendingRow?.resolved_at).not.toBeNull();

    const legacyPendingId = await insertPendingProposal(roadmap.roadmapId, {
      operations: [
        {
          op: "update_concept",
          concept_id: conceptId,
          title: "Judul Lain",
        },
      ],
    });
    const approve = await postJson(
      `/roadmap/proposals/${legacyPendingId}/approve`,
      {}
    );
    expect(approve.status).toBe(409);
    expect(
      ((await approve.json()) as { error: { code: string } }).error.code
    ).toBe("roadmap_not_active");
  });
});

describe("multi-roadmap: Today banyak sesi", () => {
  it("menampilkan sesi untuk semua roadmap aktif dan memilih sesi lewat roadmapId", async () => {
    const first = await seedRoadmap({
      createdAt: "2026-12-20T00:00:00.000Z",
      title: "Goal Satu",
      titles: ["Konsep Satu A"],
      statuses: ["available"],
    });
    const second = await seedRoadmap({
      createdAt: "2026-12-21T00:00:00.000Z",
      title: "Goal Dua",
      titles: ["Konsep Satu B"],
      statuses: ["available"],
    });
    const third = await seedRoadmap({
      createdAt: "2026-12-22T00:00:00.000Z",
      title: "Goal Tiga",
      titles: ["Konsep Satu C"],
      statuses: ["available"],
    });
    const [a] = first.conceptIds;
    const [b] = second.conceptIds;
    const [c] = third.conceptIds;
    if (!(a && b && c)) {
      expect.unreachable();
      return;
    }
    await insertCachedLesson(a, {
      quick_check: [
        {
          question: "Soal A",
          options: ["Benar A", "Salah A"],
          correct_index: 0,
          explanation: "A benar.",
        },
      ],
    });
    await insertCachedLesson(b, {
      quick_check: [
        {
          question: "Soal B",
          options: ["Salah B", "Benar B"],
          correct_index: 1,
          explanation: "B benar.",
        },
      ],
    });
    await insertCachedLesson(c, {
      quick_check: [
        {
          question: "Soal C",
          options: ["Salah C", "Benar C"],
          correct_index: 1,
          explanation: "C benar.",
        },
      ],
    });

    const todayRes = await SELF.fetch(`${API}/today`);
    expect(todayRes.status).toBe(200);
    const today = (await todayRes.json()) as TodayResponse;
    expect(today.roadmaps).toHaveLength(3);
    expect(today.roadmaps.map((item) => item.goal.title)).toEqual([
      "Goal Tiga",
      "Goal Dua",
      "Goal Satu",
    ]);
    expect(
      today.roadmaps.every(
        (item) =>
          item.session.status === "active" &&
          item.session.concept !== null &&
          item.session.conceptStage === "lesson"
      )
    ).toBe(true);
    const sessions = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM sessions WHERE local_date = ?"
    )
      .bind(today.localDate)
      .first<{ total: number }>();
    expect(sessions?.total).toBe(3);

    // Default lesson mengikuti roadmap terpilih (terbaru = Goal Tiga).
    const defaultLesson = (await (
      await SELF.fetch(`${API}/today/lesson`)
    ).json()) as TodayLessonDto;
    expect(defaultLesson.lesson.quickCheck[0]?.question).toBe("Soal C");

    // Memilih sesi roadmap lain secara eksplisit memakai lesson roadmap itu.
    const lessonA = (await (
      await SELF.fetch(`${API}/today/lesson?roadmapId=${first.roadmapId}`)
    ).json()) as TodayLessonDto;
    expect(lessonA.lesson.quickCheck[0]?.question).toBe("Soal A");
    const lessonB = (await (
      await SELF.fetch(`${API}/today/lesson?roadmapId=${second.roadmapId}`)
    ).json()) as TodayLessonDto;
    expect(lessonB.lesson.quickCheck[0]?.question).toBe("Soal B");

    const quickA = await postJson("/today/quick-check", {
      questionIndex: 0,
      optionIndex: 0,
      roadmapId: first.roadmapId,
    });
    expect(quickA.status).toBe(200);
    const quickABody = (await quickA.json()) as QuickCheckResultDto;
    expect(quickABody.correct).toBe(true);

    const quickBDefault = await postJson("/today/quick-check", {
      questionIndex: 0,
      optionIndex: 1,
    });
    expect(quickBDefault.status).toBe(200);
    expect(((await quickBDefault.json()) as QuickCheckResultDto).correct).toBe(
      true
    );

    const missing = await SELF.fetch(
      `${API}/today/lesson?roadmapId=${crypto.randomUUID()}`
    );
    expect(missing.status).toBe(404);

    // Selesaikan sesi Goal Tiga lewat self-check review? Tidak ada review;
    // selesaikan lewat teach-back + aplikasi dengan AI mock, lalu kartu hilang.
    await createProvider();
    mockAiResponses([gradeJson(3), gradeJson(4)]);
    const teachPass = await postJson("/today/teach-back", {
      answer: "Konsep C saya jelaskan.",
      roadmapId: third.roadmapId,
    });
    expect(teachPass.status).toBe(200);
    const appPass = await postJson("/today/application", {
      answer: "Saya menerapkan Konsep C.",
      roadmapId: third.roadmapId,
    });
    expect(appPass.status).toBe(200);
    expect(((await appPass.json()) as AnswerResultDto).passed).toBe(true);

    const afterFinish = (await (
      await SELF.fetch(`${API}/today`)
    ).json()) as TodayResponse;
    const thirdAfter = afterFinish.roadmaps.find(
      (item) => item.goal.title === "Goal Tiga"
    );
    // Goal Tiga punya 1 konsep sehingga selesai otomatis dan keluar dari Today.
    expect(thirdAfter).toBeUndefined();
    expect(afterFinish.roadmaps).toHaveLength(2);
    const goalThird = await env.DB.prepare(
      "SELECT status FROM goals WHERE id = ?"
    )
      .bind(third.goalId)
      .first<{ status: string }>();
    expect(goalThird?.status).toBe("archived");
  });
});

describe("multi-roadmap: auto-selesai saat semua Concept mastered", () => {
  it("menandai roadmap selesai otomatis, menghentikan tagihan review, dan mempertahankan data di export", async () => {
    const target = await seedRoadmap({
      createdAt: "2026-12-20T00:00:00.000Z",
      title: "Goal Target",
      titles: ["Konsep Target"],
      statuses: ["available"],
    });
    const other = await seedRoadmap({
      createdAt: "2026-12-21T00:00:00.000Z",
      title: "Goal Lain",
      titles: ["Konsep Lain"],
      statuses: ["available"],
    });
    const [conceptId] = target.conceptIds;
    if (!conceptId) {
      expect.unreachable();
      return;
    }
    await postJson(`/roadmaps/${target.roadmapId}/select`, {});
    const pendingId = await insertPendingProposal(target.roadmapId, {
      operations: [
        {
          op: "update_concept",
          concept_id: conceptId,
          title: "Judul Sebelum Selesai",
        },
      ],
    });
    await createProvider();
    mockAiResponses([JSON.stringify(LESSON), gradeJson(3), gradeJson(4)]);

    const today = toLocalDateString(new Date(), TZ);
    const todayRes = (await (
      await SELF.fetch(`${API}/today`)
    ).json()) as TodayResponse;
    expect(todayRes.roadmaps).toHaveLength(2);
    const targetCard = todayRes.roadmaps.find(
      (item) => item.roadmap.id === target.roadmapId
    );
    expect(targetCard?.session.concept?.title).toBe("Konsep Target");

    const lessonRes = await SELF.fetch(
      `${API}/today/lesson?roadmapId=${target.roadmapId}`
    );
    expect(lessonRes.status).toBe(200);
    const teach = await postJson("/today/teach-back", {
      answer: "Konsep Target menghubungkan input dan output.",
      roadmapId: target.roadmapId,
    });
    expect(teach.status).toBe(200);
    const app = await postJson("/today/application", {
      answer: "Saya menerapkan Konsep Target pada kasus baru.",
      roadmapId: target.roadmapId,
    });
    expect(app.status).toBe(200);
    const appBody = (await app.json()) as AnswerResultDto;
    expect(appBody.passed).toBe(true);
    expect(appBody.conceptStatus).toBe("mastered");

    const goalRow = await env.DB.prepare(
      "SELECT status FROM goals WHERE id = ?"
    )
      .bind(target.goalId)
      .first<{ status: string }>();
    expect(goalRow?.status).toBe("archived");
    const roadmapRow = await env.DB.prepare(
      "SELECT status, finished_reason FROM roadmaps WHERE id = ?"
    )
      .bind(target.roadmapId)
      .first<{ finished_reason: string | null; status: string }>();
    expect(roadmapRow).toEqual({
      status: "archived",
      finished_reason: "completed",
    });
    const proposalRow = await env.DB.prepare(
      "SELECT status, resolved_at FROM roadmap_proposals WHERE id = ?"
    )
      .bind(pendingId)
      .first<{ resolved_at: string | null; status: string }>();
    expect(proposalRow?.status).toBe("rejected");
    expect(proposalRow?.resolved_at).not.toBeNull();

    const list = (await (
      await SELF.fetch(`${API}/roadmaps`)
    ).json()) as RoadmapListDto;
    expect(list.selectedRoadmapId).toBe(other.roadmapId);
    expect(list.active.map((item) => item.roadmap.id)).toEqual([
      other.roadmapId,
    ]);
    expect(list.finished[0]).toMatchObject({
      roadmap: {
        id: target.roadmapId,
        status: "archived",
        finishedReason: "completed",
      },
      progress: { mastered: 1, total: 1 },
    });

    // Review item konsep roadmap selesai tetap ada, tapi tidak ditagih di Today/OpenClaw.
    const reviewRow = await env.DB.prepare(
      "SELECT id FROM review_items WHERE concept_id = ?"
    )
      .bind(conceptId)
      .first<{ id: string }>();
    expect(reviewRow?.id).toBeTruthy();
    await env.DB.prepare(
      "UPDATE review_items SET due_at = ? WHERE concept_id = ?"
    )
      .bind(today, conceptId)
      .run();

    const afterToday = (await (
      await SELF.fetch(`${API}/today`)
    ).json()) as TodayResponse;
    expect(afterToday.roadmaps.map((item) => item.roadmap.id)).toEqual([
      other.roadmapId,
    ]);
    expect(
      afterToday.roadmaps.some((item) =>
        item.session.recall.some(
          (recall) => recall.conceptTitle === "Konsep Target"
        )
      )
    ).toBe(false);

    const contextRes = await SELF.fetch(`${API}/integration/context`, {
      headers: {
        Authorization: `Bearer ${env.INTEGRATION_TOKEN}`,
      },
    });
    expect(contextRes.status).toBe(200);
    const context = (await contextRes.json()) as {
      roadmaps: Array<{ dueReviews: number; roadmap: { id: string } }>;
      selectedRoadmapId: string | null;
    };
    expect(context.selectedRoadmapId).toBe(other.roadmapId);
    expect(context.roadmaps.map((item) => item.roadmap.id)).toEqual([
      other.roadmapId,
    ]);
    expect(context.roadmaps.every((item) => item.dueReviews === 0)).toBe(true);

    const exported = (await (await SELF.fetch(`${API}/export`)).json()) as {
      goals: Array<{ id: string; status: string }>;
      review_items: Array<{ concept_id: string; due_at: string }>;
      roadmaps: Array<{
        finished_reason: string | null;
        id: string;
        status: string;
      }>;
    };
    expect(
      exported.roadmaps.find((roadmap) => roadmap.id === target.roadmapId)
    ).toMatchObject({ status: "archived", finished_reason: "completed" });
    expect(
      exported.review_items.find((item) => item.concept_id === conceptId)
        ?.due_at
    ).toBe(today);
    expect(
      exported.goals.find((goal) => goal.id === target.goalId)?.status
    ).toBe("archived");
  });

  it("menyelesaikan roadmap otomatis saat proposal remove menyisakan semua Concept mastered", async () => {
    const roadmap = await seedRoadmap({
      statuses: ["mastered", "available"],
      titles: ["Sudah Mahir", "Belum Mahir"],
    });
    const [masteredId, removableId] = roadmap.conceptIds;
    if (!(masteredId && removableId)) {
      expect.unreachable();
      return;
    }
    const proposalId = await insertPendingProposal(roadmap.roadmapId, {
      operations: [{ op: "remove_concept", concept_id: removableId }],
    });
    const approve = await postJson(
      `/roadmap/proposals/${proposalId}/approve`,
      {}
    );
    expect(approve.status).toBe(200);
    const body = (await approve.json()) as {
      proposal: { status: string };
      roadmap: RoadmapDto;
    };
    expect(body.proposal.status).toBe("approved");
    expect(body.roadmap.status).toBe("archived");
    expect(body.roadmap.finishedReason).toBe("completed");
    expect(body.roadmap.concepts.map((concept) => concept.id)).toEqual([
      masteredId,
    ]);
    const goalRow = await env.DB.prepare(
      "SELECT status FROM goals WHERE id = ?"
    )
      .bind(roadmap.goalId)
      .first<{ status: string }>();
    expect(goalRow?.status).toBe("archived");
  });
});
