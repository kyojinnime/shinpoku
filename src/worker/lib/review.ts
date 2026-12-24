export const REVIEW_INTERVALS = [1, 3, 7, 14, 30, 60] as const;
export const PASS_SCORE = 3;
export const MAX_SESSION_RECALL_ITEMS = 10;

export type ReviewKind = "recall" | "application";

export type ReviewResult = "pass" | "fail";

export interface ReviewState {
  intervalDays: number;
  lapses: number;
  lastResult: ReviewResult;
  lastScore: number | null;
  reps: number;
}

export interface ReviewItemLike {
  concept_id: string;
  due_at: string;
}

export interface ConceptLike {
  id: string;
  position: number;
  prerequisites: Array<{ id: string }>;
  status: "locked" | "available" | "learning" | "mastered";
}

/** Jenis review bergiliran mengikuti tingkat interval: 1 recall, 3 application, 7 recall, ... */
export function reviewKindForInterval(intervalDays: number): ReviewKind {
  const index = (REVIEW_INTERVALS as readonly number[]).indexOf(intervalDays);
  return index >= 0 && index % 2 === 1 ? "application" : "recall";
}

export function scorePasses(score: number): boolean {
  return score >= PASS_SCORE;
}

export function nextIntervalDays(
  currentIntervalDays: number,
  passed: boolean
): number {
  if (!passed) {
    return REVIEW_INTERVALS[0];
  }
  const lastInterval = REVIEW_INTERVALS.at(-1) ?? 60;
  const next = REVIEW_INTERVALS.find(
    (interval) => interval > currentIntervalDays
  );
  return next ?? lastInterval;
}

export function applyReviewResult(
  state: Pick<ReviewState, "intervalDays" | "lapses" | "reps">,
  passed: boolean,
  score: number | null
): ReviewState {
  const nextInterval = nextIntervalDays(state.intervalDays, passed);
  if (passed) {
    return {
      intervalDays: nextInterval,
      reps: state.reps + 1,
      lapses: state.lapses,
      lastScore: score,
      lastResult: "pass",
    };
  }
  return {
    intervalDays: nextInterval,
    reps: 0,
    lapses: state.lapses + 1,
    lastScore: score,
    lastResult: "fail",
  };
}

/** Tambah hari ke tanggal lokal YYYY-MM-DD (aritmetika kalender murni). */
export function addDaysToLocalDate(localDate: string, days: number): string {
  const [year = 1970, month = 1, day = 1] = localDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

export function computeDueDate(
  localDate: string,
  intervalDays: number
): string {
  return addDaysToLocalDate(localDate, intervalDays);
}

export function isDue(dueAt: string, todayLocalDate: string): boolean {
  return dueAt <= todayLocalDate;
}

/**
 * Ambil item due (due_at <= hari ini) dan campur antar konsep secara
 * round-robin deterministik, dibatasi `limit`.
 */
export function interleaveDueItems<T extends ReviewItemLike>(
  items: T[],
  todayLocalDate: string,
  limit = MAX_SESSION_RECALL_ITEMS
): T[] {
  const dueItems = items
    .filter((item) => isDue(item.due_at, todayLocalDate))
    .sort((a, b) => a.due_at.localeCompare(b.due_at));
  const groups = new Map<string, T[]>();
  for (const item of dueItems) {
    const group = groups.get(item.concept_id) ?? [];
    group.push(item);
    groups.set(item.concept_id, group);
  }
  const queue = [...groups.entries()]
    .sort(([conceptA, itemsA], [conceptB, itemsB]) => {
      const dueA = itemsA[0]?.due_at ?? "";
      const dueB = itemsB[0]?.due_at ?? "";
      return dueA.localeCompare(dueB) || conceptA.localeCompare(conceptB);
    })
    .map(([, group]) => group);
  const result: T[] = [];
  let added = true;
  while (result.length < limit && added) {
    added = false;
    for (const group of queue) {
      const next = group.shift();
      if (next) {
        result.push(next);
        added = true;
        if (result.length >= limit) {
          break;
        }
      }
    }
  }
  return result;
}

export function prerequisitesMet(
  concept: ConceptLike,
  statusById: Map<string, ConceptLike["status"]>
): boolean {
  return concept.prerequisites.every(
    (prerequisite) => statusById.get(prerequisite.id) === "mastered"
  );
}

/**
 * Konsep berikutnya: belum mastered, prasyarat sudah mastered; dipilih yang
 * paling awal urutannya (bisa available, learning, atau locked yang siap dibuka).
 */
export function pickNextConcept(concepts: ConceptLike[]): ConceptLike | null {
  const statusById = new Map(
    concepts.map((concept) => [concept.id, concept.status])
  );
  const sorted = [...concepts].sort((a, b) => a.position - b.position);
  for (const concept of sorted) {
    if (concept.status === "mastered") {
      continue;
    }
    if (prerequisitesMet(concept, statusById)) {
      return concept;
    }
  }
  return null;
}
