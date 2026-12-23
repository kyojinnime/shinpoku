export interface ResearchSource {
  fetchedAt: string | null;
  publisher: string;
  quote: string;
  title: string;
  url: string;
}

export type ResearchUnavailableReason =
  "not_configured" | "no_results" | "error";

export interface ResearchResult {
  available: boolean;
  queries: string[];
  reason?: ResearchUnavailableReason;
  sources: ResearchSource[];
}
