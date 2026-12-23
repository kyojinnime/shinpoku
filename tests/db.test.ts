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
