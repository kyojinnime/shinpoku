export type ChatChannel = "app" | "telegram";

export type ChatRoleDto = "user" | "assistant" | "system";

export interface ChatMessageDto {
  channel: ChatChannel;
  content: string;
  createdAt: string;
  id: string;
  role: ChatRoleDto;
}

export type ProposalStatus = "pending" | "approved" | "rejected";

export interface ProposalUpdateConcept {
  concept_id: string;
  mastery_criteria?: string[];
  op: "update_concept";
  title?: string;
  why?: string;
}

export interface ProposalAddConcept {
  after_concept_id?: string | null;
  mastery_criteria: string[];
  op: "add_concept";
  title: string;
  why: string;
}

export interface ProposalRemoveConcept {
  concept_id: string;
  op: "remove_concept";
}

export type RoadmapPatchOperation =
  ProposalAddConcept | ProposalRemoveConcept | ProposalUpdateConcept;

export interface RoadmapPatch {
  operations: RoadmapPatchOperation[];
}

export interface RoadmapProposalDto {
  channel: ChatChannel;
  createdAt: string;
  id: string;
  patch: RoadmapPatch;
  resolvedAt: string | null;
  roadmapId: string;
  status: ProposalStatus;
  summary: string;
}

export type ChatStreamEvent =
  | { text: string; type: "delta" }
  | { name: string; type: "tool" }
  | { code: string; message: string; type: "error" }
  | { messageId: string; proposalIds: string[]; type: "done" };
