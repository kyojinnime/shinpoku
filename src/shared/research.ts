import type { ConceptSourceDto } from "./roadmap";

export type ResearchSource = ConceptSourceDto;

export type ResearchUnavailableReason =
  "not_configured" | "no_results" | "error";

export interface ResearchResult {
  available: boolean;
  queries: string[];
  reason?: ResearchUnavailableReason;
  sources: ResearchSource[];
}
