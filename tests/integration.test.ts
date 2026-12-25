import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessageDto, RoadmapProposalDto } from "../src/shared/chat";
import type {
  IntegrationContextDto,
  IntegrationTodayDto,
} from "../src/shared/integration";
import type { ConceptStatus, RoadmapDto } from "../src/shared/roadmap";
import { toLocalDateString } from "../src/worker/services/budget";
import { resetDatabase } from "./reset-db";

const API = "http://example.com/api/integration";

beforeEach(resetDatabase);

afterEach(() => {
  vi.restoreAllMocks();
});

function authHeaders(
  token: string = env.INTEGRATION_TOKEN
): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

function postJson(
  path: string,
  body: unknown,
  token: string = env.INTEGRATION_TOKEN
): Promise<Response> {
  return SELF.fetch(`${API}${path}`, {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify(body),
  });
}

interface Seeded {
  conceptIds: string[];
  goalId: string;
  roadmapId: string;
}

async function seedRoadmap(
  statuses: ConceptStatus[] = ["available", "locked"],
  options: { createdAt?: string; outcome?: string; title?: string } = {}
): Promise<Seeded> {
  const goalId = crypto.randomUUID();
  const roadmapId = crypto.randomUUID();
  const now = options.createdAt ?? new Date().toISOString();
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
      "INSERT INTO roadmaps (id, goal_id, version, status, summary, approved_at, created_at) VALUES (?, ?, 3, 'active', 'Ringkasan roadmap uji.', ?, ?)"
    ).bind(roadmapId, goalId, now, now),
  ];
  for (const [index, conceptId] of conceptIds.entries()) {
    statements.push(
      env.DB.prepare(
        "INSERT INTO concepts (id, roadmap_id, title, why, mastery_criteria, position, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(
        conceptId,
        roadmapId,
        `Konsep ${index + 1}`,
        `Alasan konsep ${index + 1} penting untuk uji.`,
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

async function seedDueReview(conceptId: string): Promise<void> {
  const today = toLocalDateString(new Date(), "Asia/Jakarta");
  await env.DB.prepare(
    "INSERT INTO review_items (id, concept_id, prompt, rubric, reference_answer, due_at, interval_days, reps, lapses, created_at) VALUES (?, ?, 'Jelaskan konsep', '[\"Kriteria satu\"]', 'Jawaban acuan', ?, 1, 0, 0, ?)"
  )
    .bind(crypto.randomUUID(), conceptId, today, new Date().toISOString())
    .run();
}

describe("autentikasi & rate limit endpoint integrasi", () => {
  it("tanpa token atau token salah ditolak 401; token benar 200", async () => {
    const noToken = await SELF.fetch(`${API}/context`);
    expect(noToken.status).toBe(401);
    expect(
      ((await noToken.json()) as { error: { code: string } }).error.code
    ).toBe("unauthorized");

    const wrong = await SELF.fetch(`${API}/context`, {
      headers: authHeaders("token-salah"),
    });
    expect(wrong.status).toBe(401);

    const ok = await SELF.fetch(`${API}/context`, {
      headers: authHeaders(),
    });
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as IntegrationContextDto;
    expect(body.goal).toBeNull();
    expect(body.roadmap).toBeNull();
    expect(body.concepts).toEqual([]);
    expect(body.budget).toMatchObject({ budgetCapUsd: 5, level: "ok" });
  });

  it("mengembalikan 429 setelah 60 permintaan per menit dari klien yang sama", async () => {
    const headers = { ...authHeaders(), "CF-Connecting-IP": "203.0.113.9" };
    for (let index = 0; index < 60; index += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: pengujian batas rate limit harus berurutan agar hitungan pasti
      const res = await SELF.fetch(`${API}/context`, { headers });
      expect(res.status).toBe(200);
    }
    const blocked = await SELF.fetch(`${API}/context`, { headers });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    expect(
      ((await blocked.json()) as { error: { code: string } }).error.code
    ).toBe("rate_limited");
  });
});

describe("GET /context & /today", () => {
  it("context memuat goal, konsep sekarang, review due, progres, sesi terakhir, dan budget", async () => {
    const seeded = await seedRoadmap(["learning", "locked"]);
    const [c1, c2] = seeded.conceptIds;
    if (!(c1 && c2)) {
      expect.unreachable();
      return;
    }
    await seedDueReview(c1);
    await env.DB.prepare(
      "INSERT INTO sessions (id, goal_id, local_date, status, concept_id, content, completed_at, created_at) VALUES (?, ?, '2026-12-22', 'completed', ?, '{}', ?, ?)"
    )
      .bind(
        crypto.randomUUID(),
        seeded.goalId,
        c1,
        "2026-12-22T10:00:00.000Z",
        "2026-12-22T09:00:00.000Z"
      )
      .run();
    await env.DB.prepare(
      "INSERT INTO usage_records (id, purpose, provider_id, model, tokens_in, tokens_out, cost_micros, estimated, created_at) VALUES (?, 'chat', NULL, 'm', 100, 50, 1000000, 0, ?)"
    )
      .bind(crypto.randomUUID(), new Date().toISOString())
      .run();

    const res = await SELF.fetch(`${API}/context`, { headers: authHeaders() });
    expect(res.status).toBe(200);
    const body = (await res.json()) as IntegrationContextDto;
    expect(body.goal).toMatchObject({
      id: seeded.goalId,
      title: "Goal Uji",
      outcome: "Menguasai konsep uji",
    });
    expect(body.roadmap).toEqual({
      id: seeded.roadmapId,
      version: 3,
      summary: "Ringkasan roadmap uji.",
    });
    expect(body.currentConcept).toMatchObject({
      id: c1,
      title: "Konsep 1",
      status: "learning",
      position: 1,
      masteryCriteria: ["Kriteria satu", "Kriteria dua"],
    });
    expect(body.concepts).toEqual([
      { id: c1, position: 1, status: "learning", title: "Konsep 1" },
      { id: c2, position: 2, status: "locked", title: "Konsep 2" },
    ]);
    expect(body.dueReviews).toBe(1);
    expect(body.progress).toEqual({ mastered: 0, total: 2 });
    expect(body.lastCompletedSession).toEqual({
      localDate: "2026-12-22",
      completedAt: "2026-12-22T10:00:00.000Z",
    });
    expect(body.appUrl).toBe("http://localhost:5173");
    expect(body.budget.level).toBe("ok");
    expect(body.budget.spentUsd).toBeCloseTo(1);
  });

  it("today mengembalikan ringkasan siap-announce dengan konsep, due, link PWA, dan budget", async () => {
    const seeded = await seedRoadmap(["available", "locked"]);
    const [c1] = seeded.conceptIds;
    if (!c1) {
      expect.unreachable();
      return;
    }
    const res = await SELF.fetch(`${API}/today`, { headers: authHeaders() });
    expect(res.status).toBe(200);
    const body = (await res.json()) as IntegrationTodayDto;
    expect(body.goalTitle).toBe("Goal Uji");
    expect(body.concept).toMatchObject({
      id: c1,
      title: "Konsep 1",
      why: "Alasan konsep 1 penting untuk uji.",
      masteryCriteria: ["Kriteria satu", "Kriteria dua"],
    });
    expect(body.link).toBe("http://localhost:5173/today");
    expect(body.dueReviews).toBe(0);
    expect(body.sessionStatus).toBe("active");
    expect(body.progress).toEqual({ mastered: 0, total: 2 });
    expect(body.budget.budgetCapUsd).toBe(5);
    expect(body.teachBackPrompt).toContain("Konsep 1");

    const context = (await (
      await SELF.fetch(`${API}/context`, { headers: authHeaders() })
    ).json()) as IntegrationContextDto;
    expect(context.currentConcept?.id).toBe(c1);
    expect(context.currentConcept?.status).toBe("learning");

    const second = await SELF.fetch(`${API}/today`, { headers: authHeaders() });
    expect(second.status).toBe(200);
  });

  it("today tanpa roadmap mengembalikan 404 roadmap_not_found", async () => {
    const res = await SELF.fetch(`${API}/today`, { headers: authHeaders() });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "roadmap_not_found"
    );
  });
});

describe("POST /research, /chat-log, /roadmap/propose", () => {
  it("research tanpa Tavily mengembalikan available:false dan memvalidasi payload", async () => {
    const res = await postJson("/research", {
      queries: ["typescript generics"],
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      available: false,
      reason: "not_configured",
      sources: [],
      queries: ["typescript generics"],
    });

    const invalid = await postJson("/research", { queries: [] });
    expect(invalid.status).toBe(400);
    const extra = await postJson("/research", {
      queries: ["a"],
      unknown: true,
    });
    expect(extra.status).toBe(400);
  });

  it("chat-log menyimpan pesan telegram yang muncul di riwayat chat", async () => {
    const created = await postJson("/chat-log", {
      role: "user",
      content: "Halo dari Telegram",
    });
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as { message: ChatMessageDto };
    expect(createdBody.message).toMatchObject({
      channel: "telegram",
      role: "user",
      content: "Halo dari Telegram",
    });

    const list = await SELF.fetch("http://example.com/api/chat/messages");
    const listBody = (await list.json()) as { messages: ChatMessageDto[] };
    expect(listBody.messages).toHaveLength(1);
    expect(listBody.messages[0]).toMatchObject({
      channel: "telegram",
      content: "Halo dari Telegram",
    });

    expect(
      (await postJson("/chat-log", { role: "system", content: "x" })).status
    ).toBe(400);
    expect(
      (await postJson("/chat-log", { role: "user", content: " " })).status
    ).toBe(400);
    expect(
      (await postJson("/chat-log", { role: "user", content: "x", extra: 1 }))
        .status
    ).toBe(400);
  });

  it("roadmap/propose membuat proposal pending channel telegram yang bisa di-approve", async () => {
    const noRoadmap = await postJson("/roadmap/propose", {
      summary: "Ubah judul konsep",
      patch: {
        operations: [{ op: "update_concept", concept_id: "x", title: "Baru" }],
      },
    });
    expect(noRoadmap.status).toBe(404);

    const seeded = await seedRoadmap();
    const [c1] = seeded.conceptIds;
    if (!c1) {
      expect.unreachable();
      return;
    }
    const invalid = await postJson("/roadmap/propose", {
      summary: "x",
      patch: { operations: [] },
    });
    expect(invalid.status).toBe(400);

    const numericId = await postJson("/roadmap/propose", {
      summary: "Tambah konsep setelah nomor 1",
      patch: {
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
      },
    });
    expect(numericId.status).toBe(400);
    const numericError = (await numericId.json()) as {
      error: { code: string; message: string };
    };
    expect(numericError.error.code).toBe("concept_not_found");
    expect(numericError.error.message).toContain("UUID konsep");
    const pendingAfterInvalid = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM roadmap_proposals"
    ).first<{ total: number }>();
    expect(pendingAfterInvalid?.total).toBe(0);

    const created = await postJson("/roadmap/propose", {
      summary: "Perjelas judul konsep pertama",
      patch: {
        operations: [
          {
            op: "update_concept",
            concept_id: c1,
            title: "Konsep Satu (Telegram)",
          },
        ],
      },
    });
    expect(created.status).toBe(201);
    const { proposal } = (await created.json()) as {
      proposal: RoadmapProposalDto;
    };
    expect(proposal).toMatchObject({
      channel: "telegram",
      status: "pending",
      summary: "Perjelas judul konsep pertama",
      roadmapId: seeded.roadmapId,
    });

    const pending = (await (
      await SELF.fetch("http://example.com/api/roadmap/proposals")
    ).json()) as { proposals: RoadmapProposalDto[] };
    expect(pending.proposals.map((item) => item.id)).toEqual([proposal.id]);

    const approve = await SELF.fetch(
      `http://example.com/api/roadmap/proposals/${proposal.id}/approve`,
      { method: "POST" }
    );
    expect(approve.status).toBe(200);
    const after = (await (
      await SELF.fetch("http://example.com/api/roadmap")
    ).json()) as { roadmap: RoadmapDto };
    expect(after.roadmap.version).toBe(4);
    expect(after.roadmap.concepts[0]?.title).toBe("Konsep Satu (Telegram)");
  });
});

describe("multi-roadmap di endpoint integrasi", () => {
  it("context & today memuat semua roadmap aktif beserta sesi dan review due masing-masing", async () => {
    const first = await seedRoadmap(["available", "locked"], {
      createdAt: "2026-12-20T00:00:00.000Z",
      outcome: "Menguasai dasar A",
      title: "Goal A",
    });
    const second = await seedRoadmap(["available", "locked"], {
      createdAt: "2026-12-21T00:00:00.000Z",
      outcome: "Menguasai dasar B",
      title: "Goal B",
    });
    const third = await seedRoadmap(["available", "locked"], {
      createdAt: "2026-12-22T00:00:00.000Z",
      outcome: "Menguasai dasar C",
      title: "Goal C",
    });
    for (const seeded of [first, second, third]) {
      const [conceptId] = seeded.conceptIds;
      if (conceptId) {
        // biome-ignore lint/performance/noAwaitInLoops: tiga roadmap aktif berurutan agar due_at konsisten
        await seedDueReview(conceptId);
      }
    }
    const selectRes = await SELF.fetch(
      `http://example.com/api/roadmaps/${second.roadmapId}/select`,
      { method: "POST" }
    );
    expect(selectRes.status).toBe(200);

    const contextRes = await SELF.fetch(`${API}/context`, {
      headers: authHeaders(),
    });
    expect(contextRes.status).toBe(200);
    const context = (await contextRes.json()) as IntegrationContextDto;
    expect(context.selectedRoadmapId).toBe(second.roadmapId);
    expect(context.roadmaps).toHaveLength(3);
    expect(context.roadmaps.map((item) => item.goal.title)).toEqual([
      "Goal C",
      "Goal B",
      "Goal A",
    ]);
    expect(
      context.roadmaps.map((item) => ({
        selected: item.selected,
        title: item.goal.title,
      }))
    ).toEqual([
      { selected: false, title: "Goal C" },
      { selected: true, title: "Goal B" },
      { selected: false, title: "Goal A" },
    ]);
    for (const item of context.roadmaps) {
      expect(item.dueReviews).toBe(1);
      expect(item.progress).toEqual({ mastered: 0, total: 2 });
      expect(item.concepts).toHaveLength(2);
      expect(item.currentConcept?.title).toBe("Konsep 1");
    }
    const selectedItem = context.roadmaps.find((item) => item.selected);
    expect(context.goal?.title).toBe("Goal B");
    expect(context.goal?.outcome).toBe("Menguasai dasar B");
    expect(context.roadmap?.id).toBe(second.roadmapId);
    expect(context.concepts.map((concept) => concept.id)).toEqual(
      selectedItem?.concepts.map((concept) => concept.id)
    );
    expect(context.currentConcept?.id).toBe(selectedItem?.currentConcept?.id);
    expect(context.dueReviews).toBe(1);

    const todayRes = await SELF.fetch(`${API}/today`, {
      headers: authHeaders(),
    });
    expect(todayRes.status).toBe(200);
    const today = (await todayRes.json()) as IntegrationTodayDto;
    expect(today.roadmaps).toHaveLength(3);
    expect(today.roadmaps.map((item) => item.goalTitle)).toEqual([
      "Goal C",
      "Goal B",
      "Goal A",
    ]);
    for (const item of today.roadmaps) {
      expect(item.dueReviews).toBe(1);
      expect(item.progress).toEqual({ mastered: 0, total: 2 });
      expect(item.sessionStatus).toBe("active");
      expect(item.concept?.title).toBe("Konsep 1");
      expect(item.roadmapId).toBeTruthy();
    }
    expect(today.roadmaps.find((item) => item.selected)?.goalTitle).toBe(
      "Goal B"
    );
    expect(today.goalTitle).toBe("Goal B");
    expect(today.concept?.id).toBe(second.conceptIds[0]);
    expect(today.dueReviews).toBe(1);
    expect(today.roadmaps.find((item) => item.selected)?.goalTitle).toBe(
      "Goal B"
    );
  });

  it("proposal menarget roadmap terpilih atau roadmap_id eksplisit dan menolak roadmap non-aktif", async () => {
    const first = await seedRoadmap(["available"], {
      createdAt: "2026-12-20T00:00:00.000Z",
      title: "Goal A",
    });
    const second = await seedRoadmap(["available"], {
      createdAt: "2026-12-21T00:00:00.000Z",
      title: "Goal B",
    });
    const third = await seedRoadmap(["available"], {
      createdAt: "2026-12-22T00:00:00.000Z",
      title: "Goal C",
    });
    const [aConcept, bConcept, cConcept] = [
      first.conceptIds[0],
      second.conceptIds[0],
      third.conceptIds[0],
    ];
    if (!(aConcept && bConcept && cConcept)) {
      expect.unreachable();
      return;
    }
    const selectRes = await SELF.fetch(
      `http://example.com/api/roadmaps/${first.roadmapId}/select`,
      { method: "POST" }
    );
    expect(selectRes.status).toBe(200);

    const implicit = await postJson("/roadmap/propose", {
      summary: "Perbarui konsep di roadmap terpilih",
      patch: {
        operations: [
          {
            op: "update_concept",
            concept_id: aConcept,
            title: "Judul A Baru",
          },
        ],
      },
    });
    expect(implicit.status).toBe(201);
    const implicitBody = (await implicit.json()) as {
      proposal: RoadmapProposalDto;
    };
    expect(implicitBody.proposal.roadmapId).toBe(first.roadmapId);
    expect(implicitBody.proposal.roadmapId).not.toBe(third.roadmapId);

    const explicit = await postJson("/roadmap/propose", {
      roadmap_id: second.roadmapId,
      summary: "Perbarui konsep di roadmap B",
      patch: {
        operations: [
          {
            op: "update_concept",
            concept_id: bConcept,
            title: "Judul B Baru",
          },
        ],
      },
    });
    expect(explicit.status).toBe(201);
    const explicitBody = (await explicit.json()) as {
      proposal: RoadmapProposalDto;
    };
    expect(explicitBody.proposal.roadmapId).toBe(second.roadmapId);

    const archiveThird = await SELF.fetch(
      `http://example.com/api/roadmaps/${third.roadmapId}/archive`,
      { method: "POST" }
    );
    expect(archiveThird.status).toBe(200);
    const archivedTarget = await postJson("/roadmap/propose", {
      roadmap_id: third.roadmapId,
      summary: "Perbarui konsep di roadmap C yang diarsipkan",
      patch: {
        operations: [
          {
            op: "update_concept",
            concept_id: cConcept,
            title: "Judul C Baru",
          },
        ],
      },
    });
    expect(archivedTarget.status).toBe(404);
    expect(
      ((await archivedTarget.json()) as { error: { code: string } }).error.code
    ).toBe("roadmap_not_found");

    const invalidTarget = await postJson("/roadmap/propose", {
      roadmap_id: crypto.randomUUID(),
      summary: "Target tidak ada",
      patch: {
        operations: [
          {
            op: "update_concept",
            concept_id: aConcept,
            title: "Judul Lain",
          },
        ],
      },
    });
    expect(invalidTarget.status).toBe(404);

    const counts = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM roadmap_proposals WHERE status = 'pending'"
    ).first<{ total: number }>();
    expect(counts?.total).toBe(2);
  });
});
