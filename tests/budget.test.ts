import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  budgetLevel,
  budgetPercent,
  computeCostMicros,
  getBudgetStatus,
  usdToMicros,
  zonedMonthWindow,
} from "../src/worker/services/budget";
import { getUsageSummary, recordUsage } from "../src/worker/services/usage";
import { resetDatabase } from "./reset-db";

describe("perhitungan biaya & level budget", () => {
  it("menghitung cost_micros dari token dan harga per 1 juta token", () => {
    // 1.000 token * $2 + 500 token * $10 = $0.002 + $0.005 = $0.007 = 7.000 micros
    expect(computeCostMicros(1000, 500, 2, 10)).toBe(7000);
    expect(computeCostMicros(0, 0, 5, 5)).toBe(0);
    expect(computeCostMicros(1000, 0, 2.5, 0)).toBe(2500);
    expect(computeCostMicros(1, 1, 0.1, 0.2)).toBe(0);
  });

  it("menentukan level budget pada batas 80% dan 100%", () => {
    const cap = usdToMicros(5); // 5_000_000
    expect(budgetLevel(0, cap)).toBe("ok");
    expect(budgetLevel(3_999_999, cap)).toBe("ok"); // 79,99998%
    expect(budgetLevel(4_000_000, cap)).toBe("warning"); // 80%
    expect(budgetLevel(4_999_999, cap)).toBe("warning"); // 99,99998%
    expect(budgetLevel(5_000_000, cap)).toBe("blocked"); // 100%
    expect(budgetLevel(6_000_000, cap)).toBe("blocked");
  });

  it("budget cap 0 selalu memblokir panggilan", () => {
    expect(budgetLevel(0, 0)).toBe("blocked");
    expect(budgetPercent(0, 0)).toBe(100);
  });

  it("menghitung persentase satu desimal", () => {
    const cap = usdToMicros(5);
    expect(budgetPercent(0, cap)).toBe(0);
    expect(budgetPercent(usdToMicros(0.84), cap)).toBe(16.8);
    expect(budgetPercent(cap, cap)).toBe(100);
    expect(budgetPercent(cap * 2, cap)).toBe(200);
  });
});

describe("jendela bulan di zona waktu", () => {
  it("menghitung bulan berjalan di UTC", () => {
    const window = zonedMonthWindow(
      new Date("2026-12-23T10:00:00.000Z"),
      "UTC"
    );
    expect(window).toEqual({
      monthKey: "2026-12",
      startIso: "2026-12-01T00:00:00.000Z",
      endIso: "2027-01-01T00:00:00.000Z",
    });
  });

  it("mengikuti pergantian bulan lokal Asia/Jakarta (UTC+7)", () => {
    // 31 Jan 18:00 UTC = 1 Feb 01:00 WIB
    const window = zonedMonthWindow(
      new Date("2026-01-31T18:00:00.000Z"),
      "Asia/Jakarta"
    );
    expect(window).toEqual({
      monthKey: "2026-02",
      startIso: "2026-01-31T17:00:00.000Z",
      endIso: "2026-02-28T17:00:00.000Z",
    });
  });

  it("menangani pergeseran DST di America/New_York", () => {
    // November: mulai EDT (UTC-4), akhir bulan EST (UTC-5)
    const window = zonedMonthWindow(
      new Date("2026-11-15T12:00:00.000Z"),
      "America/New_York"
    );
    expect(window).toEqual({
      monthKey: "2026-11",
      startIso: "2026-11-01T04:00:00.000Z",
      endIso: "2026-12-01T05:00:00.000Z",
    });
  });
});

describe("status & ringkasan usage di D1", () => {
  beforeEach(resetDatabase);

  it("hanya menjumlahkan usage pada bulan berjalan (zona waktu settings)", async () => {
    await recordUsage(env.DB, {
      purpose: "session",
      providerId: null,
      model: "m1",
      tokensIn: 1000,
      tokensOut: 500,
      estimated: false,
      priceIn: 2,
      priceOut: 10,
      createdAt: "2026-12-10T05:00:00.000Z",
    });
    await recordUsage(env.DB, {
      purpose: "chat",
      providerId: null,
      model: "m2",
      tokensIn: 0,
      tokensOut: 1000,
      estimated: true,
      priceIn: 0,
      priceOut: 3,
      createdAt: "2026-12-11T05:00:00.000Z",
    });
    // Bulan sebelumnya — tidak boleh ikut dihitung.
    await recordUsage(env.DB, {
      purpose: "roadmap",
      providerId: null,
      model: "m3",
      tokensIn: 100,
      tokensOut: 100,
      estimated: false,
      priceIn: 100,
      priceOut: 100,
      createdAt: "2026-11-30T16:00:00.000Z",
    });

    const now = new Date("2026-12-23T10:00:00.000Z");
    const status = await getBudgetStatus(env.DB, now);
    expect(status.monthKey).toBe("2026-12");
    expect(status.spentMicros).toBe(7000 + 3000);
    expect(status.spentUsd).toBeCloseTo(0.01, 6);
    expect(status.level).toBe("ok");

    const summary = await getUsageSummary(env.DB, now);
    expect(summary.totals.calls).toBe(2);
    expect(summary.totals.tokensIn).toBe(1000);
    expect(summary.totals.tokensOut).toBe(1500);
    expect(summary.totals.costMicros).toBe(10_000);
    expect(summary.byPurpose).toEqual([
      {
        purpose: "chat",
        calls: 1,
        tokensIn: 0,
        tokensOut: 1000,
        costMicros: 3000,
        costUsd: 0.003,
      },
      {
        purpose: "session",
        calls: 1,
        tokensIn: 1000,
        tokensOut: 500,
        costMicros: 7000,
        costUsd: 0.007,
      },
    ]);
    expect(summary.recent).toHaveLength(3);
    expect(summary.recent[0].createdAt).toBe("2026-12-11T05:00:00.000Z");
  });

  it("membaca budget cap dari settings dan memberi level warning/blocked", async () => {
    await recordUsage(env.DB, {
      purpose: "chat",
      providerId: null,
      model: "m",
      tokensIn: 8000,
      tokensOut: 0,
      estimated: false,
      priceIn: 1,
      priceOut: 0,
      createdAt: "2026-12-10T05:00:00.000Z",
    });
    const now = new Date("2026-12-23T10:00:00.000Z");

    await env.DB.prepare(
      "UPDATE settings SET value = ? WHERE key = 'budget_cap_usd'"
    )
      .bind("0.01")
      .run(); // cap = 10.000 micros; spent 8.000 = 80%
    const warning = await getBudgetStatus(env.DB, now);
    expect(warning.level).toBe("warning");
    expect(warning.percent).toBe(80);

    await env.DB.prepare(
      "UPDATE settings SET value = ? WHERE key = 'budget_cap_usd'"
    )
      .bind("0.008")
      .run(); // cap = 8.000 micros; spent = cap
    const blocked = await getBudgetStatus(env.DB, now);
    expect(blocked.level).toBe("blocked");
    expect(blocked.percent).toBe(100);
  });
});
