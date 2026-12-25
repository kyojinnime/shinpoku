import type { ConceptSourceDto } from "./roadmap";

export type ChatChannel = "app" | "telegram";

export type ChatRoleDto = "user" | "assistant" | "system";

export interface ChatMessageDto {
  channel: ChatChannel;
  content: string;
  createdAt: string;
  id: string;
  role: ChatRoleDto;
  sources: ConceptSourceDto[];
}

export type ProposalStatus = "pending" | "approved" | "rejected";

export interface ProposalUpdateConcept {
  concept_id: string;
  mastery_criteria?: string[];
  objective?: string;
  op: "update_concept";
  title?: string;
  why?: string;
}

export interface ProposalAddConcept {
  after_concept_id?: string | null;
  mastery_criteria: string[];
  objective?: string;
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

export interface TutorChatContextDto {
  answer: string;
  conceptTitle: string;
  feedback: string;
  lessonSummary: string;
  prompt: string;
}

export type ChatStreamEvent =
  | { text: string; type: "delta" }
  | { name: string; type: "tool" }
  | { code: string; message: string; type: "error" }
  | {
      messageId: string;
      onboardingOutcome: string | null;
      proposalIds: string[];
      sources: ConceptSourceDto[];
      type: "done";
    };
