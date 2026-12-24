import { describe, expect, it } from "vitest";
import type { ConceptLike } from "../src/worker/lib/review";
import {
  addDaysToLocalDate,
  applyReviewResult,
  computeDueDate,
  interleaveDueItems,
  isDue,
  nextIntervalDays,
  pickNextConcept,
  REVIEW_INTERVALS,
  reviewKindForInterval,
  scorePasses,
} from "../src/worker/lib/review";

describe("interval review bertahap", () => {
  it("lulus menaikkan satu tingkat: 1 → 3 → 7 → 14 → 30 → 60 dan berhenti di 60", () => {
    expect([...REVIEW_INTERVALS]).toEqual([1, 3, 7, 14, 30, 60]);
    const chain: number[] = [];
    let current = 1;
    for (let index = 0; index < 7; index += 1) {
      current = nextIntervalDays(current, true);
      chain.push(current);
    }
    expect(chain).toEqual([3, 7, 14, 30, 60, 60, 60]);
  });

  it("gagal selalu reset ke 1 hari dari level mana pun", () => {
    for (const interval of [1, 3, 7, 14, 30, 60]) {
      expect(nextIntervalDays(interval, false)).toBe(1);
    }
  });

  it("nilai di antara interval dibulatkan ke interval lebih tinggi berikutnya", () => {
    expect(nextIntervalDays(4, true)).toBe(7);
    expect(nextIntervalDays(0, true)).toBe(1);
  });

  it("jenis review bergiliran mengikuti interval: 1/7/30 recall, 3/14/60 application", () => {
    expect(
      REVIEW_INTERVALS.map((interval) => reviewKindForInterval(interval))
    ).toEqual([
      "recall",
      "application",
      "recall",
      "application",
      "recall",
      "application",
    ]);
    expect(reviewKindForInterval(5)).toBe("recall");
  });

  it("skor 3 dan 4 lulus; skor 1 dan 2 gagal", () => {
    expect(scorePasses(1)).toBe(false);
    expect(scorePasses(2)).toBe(false);
    expect(scorePasses(3)).toBe(true);
    expect(scorePasses(4)).toBe(true);
  });

  it("applyReviewResult: lulus menambah reps; gagal menambah lapses dan reset reps", () => {
    expect(
      applyReviewResult({ intervalDays: 3, reps: 2, lapses: 1 }, true, 4)
    ).toEqual({
      intervalDays: 7,
      reps: 3,
      lapses: 1,
      lastScore: 4,
      lastResult: "pass",
    });
    expect(
      applyReviewResult({ intervalDays: 30, reps: 5, lapses: 1 }, false, 2)
    ).toEqual({
      intervalDays: 1,
      reps: 0,
      lapses: 2,
      lastScore: 2,
      lastResult: "fail",
    });
    expect(
      applyReviewResult({ intervalDays: 7, reps: 1, lapses: 0 }, true, null)
    ).toEqual({
      intervalDays: 14,
      reps: 2,
      lapses: 0,
      lastScore: null,
      lastResult: "pass",
    });
  });
});

describe("tanggal lokal & jatuh tempo", () => {
  it("menambah hari melewati batas bulan, tahun, dan kabisat", () => {
    expect(addDaysToLocalDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysToLocalDate("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDaysToLocalDate("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDaysToLocalDate("2026-01-31", 30)).toBe("2026-03-02");
    expect(addDaysToLocalDate("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("computeDueDate dan isDue membandingkan tanggal lokal", () => {
    expect(computeDueDate("2026-12-23", 7)).toBe("2026-12-30");
    expect(isDue("2026-12-23", "2026-12-23")).toBe(true);
    expect(isDue("2026-12-22", "2026-12-23")).toBe(true);
    expect(isDue("2026-12-24", "2026-12-23")).toBe(false);
  });
});

describe("interleaving item review", () => {
  it("hanya mengambil item due, mencampur antar konsep, dan menghormati limit", () => {
    const items = [
      { id: "a1", concept_id: "A", due_at: "2026-12-21" },
      { id: "a2", concept_id: "A", due_at: "2026-12-23" },
      { id: "a3", concept_id: "A", due_at: "2026-12-23" },
      { id: "b1", concept_id: "B", due_at: "2026-12-22" },
      { id: "b2", concept_id: "B", due_at: "2026-12-23" },
      { id: "c1", concept_id: "C", due_at: "2026-12-24" },
    ];
    const ordered = interleaveDueItems(items, "2026-12-23", 10);
    expect(ordered.map((item) => item.id)).toEqual([
      "a1",
      "b1",
      "a2",
      "b2",
      "a3",
    ]);
    expect(ordered.some((item) => item.id === "c1")).toBe(false);

    const limited = interleaveDueItems(items, "2026-12-23", 3);
    expect(limited.map((item) => item.id)).toEqual(["a1", "b1", "a2"]);
    expect(limited.slice(0, 2).map((item) => item.concept_id)).toEqual([
      "A",
      "B",
    ]);
  });

  it("deterministik untuk input yang sama dan kosong bila tidak ada yang due", () => {
    const items = [
      { concept_id: "A", due_at: "2026-12-23" },
      ...Array.from({ length: 3 }, (_, index) => ({
        concept_id: `B${index}`,
        due_at: "2026-12-23",
      })),
    ];
    expect(interleaveDueItems(items, "2026-12-23")).toEqual(
      interleaveDueItems([...items].reverse(), "2026-12-23")
    );
    expect(interleaveDueItems([], "2026-12-23")).toEqual([]);
  });
});

describe("pemilihan konsep baru berdasarkan prasyarat", () => {
  const concept = (
    id: string,
    position: number,
    prerequisites: string[],
    status: ConceptLike["status"]
  ): ConceptLike => ({
    id,
    position,
    status,
    prerequisites: prerequisites.map((prerequisiteId) => ({
      id: prerequisiteId,
    })),
  });

  it("memilih konsep paling awal yang prasyaratnya sudah mastered", () => {
    const concepts = [
      concept("A", 1, [], "mastered"),
      concept("B", 2, ["A"], "available"),
      concept("C", 3, ["B"], "locked"),
    ];
    expect(pickNextConcept(concepts)?.id).toBe("B");
  });

  it("melewati konsep locked yang prasyaratnya belum mastered", () => {
    const concepts = [
      concept("A", 1, [], "learning"),
      concept("B", 2, ["A"], "locked"),
      concept("C", 3, ["B"], "locked"),
    ];
    expect(pickNextConcept(concepts)?.id).toBe("A");
  });

  it("konsep learning yang prasyaratnya sudah mastered dipilih lagi", () => {
    const concepts = [
      concept("A", 1, [], "mastered"),
      concept("B", 2, ["A"], "learning"),
      concept("C", 3, ["B"], "locked"),
    ];
    expect(pickNextConcept(concepts)?.id).toBe("B");
  });

  it("mengembalikan null bila semua sudah mastered / prasyarat belum siap", () => {
    expect(
      pickNextConcept([
        concept("A", 1, [], "mastered"),
        concept("B", 2, ["A"], "mastered"),
      ])
    ).toBeNull();
    expect(pickNextConcept([concept("A", 1, ["Z"], "available")])).toBeNull();
    expect(pickNextConcept([])).toBeNull();
  });
});
