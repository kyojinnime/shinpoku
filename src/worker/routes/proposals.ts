import type { Context } from "hono";
import { Hono } from "hono";
import type { ProposalStatus } from "../../shared/chat";
import type { AppEnv } from "../env";
import {
  approveProposal,
  listProposals,
  ProposalError,
  rejectProposal,
} from "../services/proposals";
import { SettingsError } from "../services/settings";
import { jsonError } from "./settings";

const STATUS_FILTERS: Array<ProposalStatus | "all"> = [
  "pending",
  "approved",
  "rejected",
  "all",
];

function parseStatus(raw: string | undefined): ProposalStatus | "all" {
  return STATUS_FILTERS.includes(raw as ProposalStatus | "all")
    ? (raw as ProposalStatus | "all")
    : "pending";
}

function handleError(c: Context, error: unknown) {
  if (error instanceof ProposalError) {
    return jsonError(c, error.status, error.code, error.message);
  }
  if (error instanceof SettingsError) {
    return jsonError(c, error.status, error.code, error.message);
  }
  throw error;
}

export const proposalsRoutes = new Hono<AppEnv>();

proposalsRoutes.get("/", async (c) =>
  c.json({
    proposals: await listProposals(
      c.env.DB,
      parseStatus(c.req.query("status")),
      c.req.query("roadmapId")?.trim() || undefined
    ),
  })
);

proposalsRoutes.post("/:id/approve", async (c) => {
  try {
    return c.json(await approveProposal(c.env, c.req.param("id")));
  } catch (error) {
    return handleError(c, error);
  }
});

proposalsRoutes.post("/:id/reject", async (c) => {
  try {
    return c.json({
      proposal: await rejectProposal(c.env.DB, c.req.param("id")),
    });
  } catch (error) {
    return handleError(c, error);
  }
});
