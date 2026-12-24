import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { allRows, firstRow, newId, nowIso, runQuery } from "../src/worker/db";
import { resetDatabase } from "./reset-db";

beforeEach(resetDatabase);

describe("migrasi D1 awal", () => {
  it("membuat semua tabel domain dan mengisi settings default", async () => {
    const tables = await allRows<{ name: string }>(
      env.DB,
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'd1_migrations' ORDER BY name"
    );
    const names = tables.map((row) => row.name);
    expect(names).toEqual([
      "ai_providers",
      "chat_messages",
      "concept_lessons",
      "concept_prerequisites",
      "concept_sources",
      "concepts",
      "goals",
      "review_items",
      "roadmap_proposals",
      "roadmaps",
      "session_answers",
      "sessions",
      "settings",
      "sources",
      "usage_records",
    ]);

    const timezone = await firstRow<{ value: string }>(
      env.DB,
      "SELECT value FROM settings WHERE key = ?",
      "timezone"
    );
    const budget = await firstRow<{ value: string }>(
      env.DB,
      "SELECT value FROM settings WHERE key = ?",
      "budget_cap_usd"
    );
    expect(timezone?.value).toBe("Asia/Jakarta");
    expect(budget?.value).toBe("5");
  });

  it("menyimpan dan membaca goal lewat helper db", async () => {
    const id = newId();
    const now = nowIso();
    await runQuery(
      env.DB,
      "INSERT INTO goals (id, title, outcome, level, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      id,
      "Belajar TypeScript",
      "Bisa menulis tipe generik",
      "paham_dasar",
      now,
      now
    );

    const goal = await firstRow<{
      title: string;
      minutes_per_day: number;
      days_per_week: number;
    }>(
      env.DB,
      "SELECT title, minutes_per_day, days_per_week FROM goals WHERE id = ?",
      id
    );
    expect(goal).toEqual({
      title: "Belajar TypeScript",
      minutes_per_day: 20,
      days_per_week: 5,
    });
  });

  it("menambahkan kolom penanda riset, jenis sumber, dan sumber chat dengan default aman", async () => {
    const goalId = crypto.randomUUID();
    const roadmapId = crypto.randomUUID();
    const conceptId = crypto.randomUUID();
    const now = nowIso();
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO goals (id, title, outcome, level, created_at, updated_at) VALUES (?, 'Goal', 'Outcome', 'pemula', ?, ?)"
      ).bind(goalId, now, now),
      env.DB.prepare(
        "INSERT INTO roadmaps (id, goal_id, version, status, created_at) VALUES (?, ?, 1, 'active', ?)"
      ).bind(roadmapId, goalId, now),
      env.DB.prepare(
        "INSERT INTO concepts (id, roadmap_id, title, position, status, created_at) VALUES (?, ?, 'Konsep', 1, 'available', ?)"
      ).bind(conceptId, roadmapId, now),
      env.DB.prepare(
        "INSERT INTO sources (id, url, title) VALUES (?, 'https://docs.example.org/a', 'Docs')"
      ).bind(crypto.randomUUID()),
      env.DB.prepare(
        "INSERT INTO chat_messages (id, channel, role, content) VALUES ('legacy', 'telegram', 'user', 'halo')"
      ),
    ]);
    const concept = await env.DB.prepare(
      "SELECT researched_at FROM concepts WHERE id = ?"
    )
      .bind(conceptId)
      .first<{ researched_at: string | null }>();
    expect(concept).toEqual({ researched_at: null });
    const source = await env.DB.prepare(
      "SELECT kind FROM sources WHERE url = 'https://docs.example.org/a'"
    ).first<{ kind: string }>();
    expect(source).toEqual({ kind: "article" });
    const message = await env.DB.prepare(
      "SELECT sources FROM chat_messages WHERE id = 'legacy'"
    ).first<{ sources: string }>();
    expect(message).toEqual({ sources: "[]" });
  });

  it("menolak nilai level yang tidak valid lewat CHECK constraint", async () => {
    await expect(
      runQuery(
        env.DB,
        "INSERT INTO goals (id, title, outcome, level) VALUES (?, ?, ?, ?)",
        newId(),
        "X",
        "Y",
        "invalid"
      )
    ).rejects.toThrow();
  });
});
