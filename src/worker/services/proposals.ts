import type {
  ChatChannel,
  ProposalStatus,
  RoadmapPatch,
  RoadmapProposalDto,
} from "../../shared/chat";
import type { ConceptStatus, RoadmapDto } from "../../shared/roadmap";
import { allRows, firstRow, newId, nowIso, runQuery } from "../db";
import type { Env } from "../env";
import type { ProposalOperation } from "../lib/proposal-schema";
import { roadmapPatchSchema } from "../lib/proposal-schema";
import { completeRoadmapIfAllMastered, getRoadmapById } from "./roadmap";

export class ProposalError extends Error {
  readonly code: string;
  readonly status: 400 | 404 | 409;

  constructor(code: string, message: string, status: 400 | 404 | 409 = 400) {
    super(message);
    this.name = "ProposalError";
    this.code = code;
    this.status = status;
  }
}

interface ProposalRow {
  channel: ChatChannel;
  created_at: string;
  id: string;
  patch: string;
  resolved_at: string | null;
  roadmap_id: string;
  status: ProposalStatus;
  summary: string;
}

interface ConceptRow {
  id: string;
  mastery_criteria: string;
  objective: string;
  position: number;
  status: ConceptStatus;
  title: string;
  why: string;
}

interface WorkConcept {
  contentChanged: boolean;
  dirty: boolean;
  existing: boolean;
  id: string;
  masteryCriteria: string;
  newPrereqId: string | null;
  objective: string;
  position: number;
  status: ConceptStatus;
  title: string;
  why: string;
}

function parsePatch(raw: string): RoadmapPatch | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    const checked = roadmapPatchSchema.safeParse(parsed);
    return checked.success ? checked.data : null;
  } catch {
    return null;
  }
}

function toProposalDto(row: ProposalRow): RoadmapProposalDto {
  return {
    id: row.id,
    roadmapId: row.roadmap_id,
    channel: row.channel,
    summary: row.summary,
    patch: parsePatch(row.patch) ?? { operations: [] },
    status: row.status,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

function toWorkConcept(row: ConceptRow): WorkConcept {
  return {
    id: row.id,
    existing: true,
    dirty: false,
    contentChanged: false,
    title: row.title,
    objective: row.objective,
    why: row.why,
    masteryCriteria: row.mastery_criteria,
    position: row.position,
    status: row.status,
    newPrereqId: null,
  };
}

function assertUniqueTitle(
  list: WorkConcept[],
  title: string,
  ignoreId?: string
): void {
  const key = title.trim().toLowerCase();
  const duplicate = list.some(
    (concept) =>
      concept.id !== ignoreId && concept.title.trim().toLowerCase() === key
  );
  if (duplicate) {
    throw new ProposalError(
      "duplicate_title",
      `Judul konsep sudah ada: "${title}".`,
      400
    );
  }
}

function applyUpdateOp(list: WorkConcept[], op: ProposalOperation): void {
  if (op.op !== "update_concept") {
    return;
  }
  const target = list.find((concept) => concept.id === op.concept_id);
  if (!target) {
    throw new ProposalError(
      "concept_not_found",
      `Konsep "${op.concept_id}" tidak ada di roadmap (gunakan UUID konsep, bukan nomor urut).`,
      400
    );
  }
  if (
    op.title === undefined &&
    op.objective === undefined &&
    op.why === undefined &&
    op.mastery_criteria === undefined
  ) {
    throw new ProposalError(
      "empty_update",
      "update_concept butuh minimal satu field (title/objective/why/mastery_criteria).",
      400
    );
  }
  if (op.title !== undefined) {
    assertUniqueTitle(list, op.title, op.concept_id);
    target.title = op.title;
  }
  if (op.objective !== undefined) {
    target.objective = op.objective;
  }
  if (op.why !== undefined) {
    target.why = op.why;
  }
  if (op.mastery_criteria !== undefined) {
    target.masteryCriteria = JSON.stringify(op.mastery_criteria);
  }
  target.dirty = true;
  target.contentChanged = true;
}

function applyAddOp(list: WorkConcept[], op: ProposalOperation): void {
  if (op.op !== "add_concept") {
    return;
  }
  assertUniqueTitle(list, op.title);
  let insertIndex = list.length;
  if (op.after_concept_id) {
    const index = list.findIndex(
      (concept) => concept.id === op.after_concept_id
    );
    if (index === -1) {
      throw new ProposalError(
        "concept_not_found",
        `after_concept_id "${op.after_concept_id}" tidak ada di roadmap (gunakan UUID konsep, bukan nomor urut).`,
        400
      );
    }
    insertIndex = index + 1;
  }
  const previous = insertIndex > 0 ? list[insertIndex - 1] : null;
  const newPrereqId = previous?.id ?? null;
  const status: ConceptStatus =
    previous && previous.status !== "mastered" ? "locked" : "available";
  list.splice(insertIndex, 0, {
    id: newId(),
    existing: false,
    dirty: true,
    contentChanged: true,
    title: op.title,
    objective: op.objective ?? "",
    why: op.why,
    masteryCriteria: JSON.stringify(op.mastery_criteria),
    position: insertIndex + 1,
    status,
    newPrereqId,
  });
}

function applyRemoveOp(
  list: WorkConcept[],
  removedIds: string[],
  op: ProposalOperation
): void {
  if (op.op !== "remove_concept") {
    return;
  }
  const index = list.findIndex((concept) => concept.id === op.concept_id);
  if (index === -1) {
    throw new ProposalError(
      "concept_not_found",
      `Konsep "${op.concept_id}" tidak ada di roadmap (gunakan UUID konsep, bukan nomor urut).`,
      400
    );
  }
  list.splice(index, 1);
  removedIds.push(op.concept_id);
}

function createStatements(
  db: D1Database,
  roadmapId: string,
  list: WorkConcept[],
  removedIds: string[],
  proposalId: string,
  now: string
): D1PreparedStatement[] {
  const statements: D1PreparedStatement[] = [];
  for (const concept of list) {
    if (concept.existing) {
      if (concept.dirty) {
        statements.push(
          db
            .prepare(
              "UPDATE concepts SET title = ?, objective = ?, why = ?, mastery_criteria = ?, position = ? WHERE id = ?"
            )
            .bind(
              concept.title,
              concept.objective,
              concept.why,
              concept.masteryCriteria,
              concept.position,
              concept.id
            )
        );
      }
      if (concept.contentChanged) {
        statements.push(
          db
            .prepare("DELETE FROM concept_lessons WHERE concept_id = ?")
            .bind(concept.id),
          db
            .prepare(
              "UPDATE concepts SET teach_back_passed = 0, lesson_variant = 0 WHERE id = ?"
            )
            .bind(concept.id)
        );
      }
      continue;
    }
    statements.push(
      db
        .prepare(
          "INSERT INTO concepts (id, roadmap_id, title, objective, why, mastery_criteria, position, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
        )
        .bind(
          concept.id,
          roadmapId,
          concept.title,
          concept.objective,
          concept.why,
          concept.masteryCriteria,
          concept.position,
          concept.status,
          now
        )
    );
    if (concept.newPrereqId) {
      statements.push(
        db
          .prepare(
            "INSERT INTO concept_prerequisites (concept_id, prerequisite_id) VALUES (?, ?)"
          )
          .bind(concept.id, concept.newPrereqId)
      );
    }
  }
  for (const removedId of removedIds) {
    statements.push(
      db
        .prepare(
          "DELETE FROM concept_prerequisites WHERE concept_id = ? OR prerequisite_id = ?"
        )
        .bind(removedId, removedId),
      db
        .prepare("DELETE FROM concept_sources WHERE concept_id = ?")
        .bind(removedId),
      db
        .prepare("DELETE FROM review_items WHERE concept_id = ?")
        .bind(removedId),
      db
        .prepare("UPDATE sessions SET concept_id = NULL WHERE concept_id = ?")
        .bind(removedId),
      db.prepare("DELETE FROM concepts WHERE id = ?").bind(removedId)
    );
  }
  statements.push(
    db
      .prepare("UPDATE roadmaps SET version = version + 1 WHERE id = ?")
      .bind(roadmapId),
    db
      .prepare(
        "UPDATE roadmap_proposals SET status = 'approved', resolved_at = ? WHERE id = ?"
      )
      .bind(now, proposalId)
  );
  return statements;
}

async function buildPatchPlan(
  db: D1Database,
  roadmapId: string,
  patch: RoadmapPatch
): Promise<{ list: WorkConcept[]; removedIds: string[] }> {
  const conceptRows = await allRows<ConceptRow>(
    db,
    "SELECT * FROM concepts WHERE roadmap_id = ? ORDER BY position ASC",
    roadmapId
  );
  const list = conceptRows.map(toWorkConcept);
  const removedIds: string[] = [];
  for (const op of patch.operations) {
    if (op.op === "update_concept") {
      applyUpdateOp(list, op);
    } else if (op.op === "add_concept") {
      applyAddOp(list, op);
    } else {
      applyRemoveOp(list, removedIds, op);
    }
  }
  if (list.length === 0) {
    throw new ProposalError(
      "empty_roadmap",
      "Roadmap harus punya minimal satu konsep.",
      400
    );
  }
  for (const [index, concept] of list.entries()) {
    if (concept.position !== index + 1) {
      concept.position = index + 1;
      if (concept.existing) {
        concept.dirty = true;
      }
    }
  }
  return { list, removedIds };
}

async function applyPatch(
  db: D1Database,
  roadmapId: string,
  patch: RoadmapPatch,
  proposalId: string,
  now: string
): Promise<void> {
  const { list, removedIds } = await buildPatchPlan(db, roadmapId, patch);
  const statements = createStatements(
    db,
    roadmapId,
    list,
    removedIds,
    proposalId,
    now
  );
  await db.batch(statements);
  await runQuery(
    db,
    "UPDATE concepts SET status = 'available' WHERE roadmap_id = ? AND status = 'locked' AND NOT EXISTS (SELECT 1 FROM concept_prerequisites cp JOIN concepts p ON p.id = cp.prerequisite_id WHERE cp.concept_id = concepts.id AND p.status <> 'mastered')",
    roadmapId
  );
}

async function assertRoadmapActive(
  db: D1Database,
  roadmapId: string
): Promise<void> {
  const row = await firstRow<{ goal_status: string; status: string }>(
    db,
    "SELECT r.status, g.status AS goal_status FROM roadmaps r JOIN goals g ON g.id = r.goal_id WHERE r.id = ?",
    roadmapId
  );
  if (!row) {
    throw new ProposalError(
      "roadmap_not_found",
      "Roadmap tidak ditemukan.",
      404
    );
  }
  if (row.status !== "active" || row.goal_status !== "active") {
    throw new ProposalError(
      "roadmap_not_active",
      "Roadmap sudah selesai atau diarsipkan.",
      409
    );
  }
}

export async function createProposal(
  db: D1Database,
  input: {
    channel: ChatChannel;
    patch: RoadmapPatch;
    roadmapId: string;
    summary: string;
  }
): Promise<RoadmapProposalDto> {
  await assertRoadmapActive(db, input.roadmapId);
  // Validasi penuh saat dibuat agar error ID/judul langsung kembali ke AI/OpenClaw.
  await buildPatchPlan(db, input.roadmapId, input.patch);
  const id = newId();
  const now = nowIso();
  await runQuery(
    db,
    "INSERT INTO roadmap_proposals (id, roadmap_id, channel, patch, summary, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)",
    id,
    input.roadmapId,
    input.channel,
    JSON.stringify(input.patch),
    input.summary,
    now
  );
  return {
    id,
    roadmapId: input.roadmapId,
    channel: input.channel,
    patch: input.patch,
    summary: input.summary,
    status: "pending",
    createdAt: now,
    resolvedAt: null,
  };
}

export async function listProposals(
  db: D1Database,
  status: ProposalStatus | "all" = "pending",
  roadmapId?: string
): Promise<RoadmapProposalDto[]> {
  const conditions: string[] = [];
  const params: string[] = [];
  if (status !== "all") {
    conditions.push("status = ?");
    params.push(status);
  }
  if (roadmapId) {
    conditions.push("roadmap_id = ?");
    params.push(roadmapId);
  }
  const where =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const rows = await allRows<ProposalRow>(
    db,
    `SELECT * FROM roadmap_proposals ${where} ORDER BY created_at DESC, rowid DESC`,
    ...params
  );
  return rows.map(toProposalDto);
}

async function requirePendingProposal(
  db: D1Database,
  id: string
): Promise<ProposalRow> {
  const row = await firstRow<ProposalRow>(
    db,
    "SELECT * FROM roadmap_proposals WHERE id = ?",
    id
  );
  if (!row) {
    throw new ProposalError(
      "proposal_not_found",
      "Proposal tidak ditemukan.",
      404
    );
  }
  if (row.status !== "pending") {
    throw new ProposalError(
      "already_resolved",
      "Proposal ini sudah diputuskan.",
      409
    );
  }
  return row;
}

export async function approveProposal(
  env: Pick<Env, "DB">,
  id: string
): Promise<{ proposal: RoadmapProposalDto; roadmap: RoadmapDto | null }> {
  const row = await requirePendingProposal(env.DB, id);
  await assertRoadmapActive(env.DB, row.roadmap_id);
  const patch = parsePatch(row.patch);
  if (!patch) {
    throw new ProposalError(
      "invalid_patch",
      "Patch proposal tidak valid.",
      400
    );
  }
  await applyPatch(env.DB, row.roadmap_id, patch, row.id, nowIso());
  await completeRoadmapIfAllMastered(env.DB, row.roadmap_id);
  const updated = await firstRow<ProposalRow>(
    env.DB,
    "SELECT * FROM roadmap_proposals WHERE id = ?",
    id
  );
  return {
    proposal: toProposalDto(updated ?? row),
    roadmap: await getRoadmapById(env.DB, row.roadmap_id),
  };
}

export async function rejectProposal(
  db: D1Database,
  id: string
): Promise<RoadmapProposalDto> {
  const row = await requirePendingProposal(db, id);
  await runQuery(
    db,
    "UPDATE roadmap_proposals SET status = 'rejected', resolved_at = ? WHERE id = ?",
    nowIso(),
    id
  );
  return {
    ...toProposalDto(row),
    status: "rejected",
    resolvedAt: nowIso(),
  };
}
