import type {
  ChatMessageDto,
  ChatStreamEvent,
  RoadmapProposalDto,
  TutorChatContextDto,
} from "../../shared/chat";
import type {
  CreateGoalResult,
  GoalDto,
  GoalInput,
  RoadmapDto,
  RoadmapListDto,
} from "../../shared/roadmap";
import type {
  AnswerResultDto,
  QuickCheckResultDto,
  TodayLessonDto,
  TodayResponse,
} from "../../shared/session";
import type {
  ProviderInput,
  ProviderTestResult,
  PublicProvider,
  SettingsDto,
  SettingsUpdateInput,
} from "../../shared/settings";
import type { UsageSummary } from "../../shared/usage";

export const USAGE_CHANGED_EVENT = "shinpoku:usage-changed";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(
    code: string,
    message: string,
    status: number,
    details?: unknown,
    options?: { cause?: unknown }
  ) {
    super(message, options);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...init?.headers,
      },
    });
  } catch (error) {
    throw new ApiError(
      "network_error",
      "Tidak dapat terhubung ke server. Periksa koneksi lalu coba lagi.",
      0,
      undefined,
      { cause: error }
    );
  }

  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const error = (
      payload as {
        error?: { code?: string; message?: string; details?: unknown };
      } | null
    )?.error;
    throw new ApiError(
      error?.code ?? "http_error",
      error?.message ?? `Permintaan gagal (${response.status}).`,
      response.status,
      error?.details
    );
  }

  return payload as T;
}

export function formatApiError(error: unknown): string {
  if (error instanceof ApiError) {
    const issues = (
      error.details as { issues?: { message?: string }[] } | undefined
    )?.issues;
    if (issues?.[0]?.message) {
      return `${error.message}: ${issues[0].message}`;
    }
    return error.message;
  }
  return "Terjadi kesalahan tak terduga.";
}

export const api = {
  getSettings: () => request<SettingsDto>("/api/settings"),

  updateSettings: (input: SettingsUpdateInput) =>
    request<SettingsDto>("/api/settings", {
      method: "PUT",
      body: JSON.stringify(input),
    }),

  listProviders: async () =>
    (await request<{ providers: PublicProvider[] }>("/api/providers"))
      .providers,

  createProvider: async (input: ProviderInput) =>
    (
      await request<{ provider: PublicProvider }>("/api/providers", {
        method: "POST",
        body: JSON.stringify(input),
      })
    ).provider,

  updateProvider: async (id: string, input: ProviderInput) =>
    (
      await request<{ provider: PublicProvider }>(
        `/api/providers/${encodeURIComponent(id)}`,
        {
          method: "PUT",
          body: JSON.stringify(input),
        }
      )
    ).provider,

  activateProvider: async (id: string) => {
    await request<{ provider: PublicProvider }>(
      `/api/providers/${encodeURIComponent(id)}/activate`,
      { method: "POST" }
    );
  },

  deleteProvider: (id: string) =>
    request<{ ok: true }>(`/api/providers/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  getUsage: () => request<UsageSummary>("/api/usage"),

  testProvider: async (id: string) =>
    (
      await request<{ result: ProviderTestResult }>(
        `/api/providers/${encodeURIComponent(id)}/test`,
        { method: "POST" }
      )
    ).result,

  listGoals: async () =>
    (await request<{ goals: GoalDto[] }>("/api/goals")).goals,

  getRoadmaps: () => request<RoadmapListDto>("/api/roadmaps"),

  getRoadmap: async (roadmapId?: string) =>
    (
      await request<{ roadmap: RoadmapDto }>(
        roadmapId
          ? `/api/roadmap?roadmapId=${encodeURIComponent(roadmapId)}`
          : "/api/roadmap"
      )
    ).roadmap,

  selectRoadmap: (roadmapId: string) =>
    request<{ selectedRoadmapId: string }>(
      `/api/roadmaps/${encodeURIComponent(roadmapId)}/select`,
      { method: "POST" }
    ),

  archiveRoadmap: (roadmapId: string) =>
    request<{ ok: true; selectedRoadmapId: string | null }>(
      `/api/roadmaps/${encodeURIComponent(roadmapId)}/archive`,
      { method: "POST" }
    ),

  createGoal: (input: GoalInput) =>
    request<CreateGoalResult>("/api/goals", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  getToday: () => request<TodayResponse>("/api/today"),

  getTodayLesson: (roadmapId?: string) =>
    request<TodayLessonDto>(
      roadmapId
        ? `/api/today/lesson?roadmapId=${encodeURIComponent(roadmapId)}`
        : "/api/today/lesson"
    ),

  submitQuickCheck: (input: {
    optionIndex: number;
    questionIndex: number;
    roadmapId?: string;
  }) =>
    request<QuickCheckResultDto>("/api/today/quick-check", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  submitRecall: (input: {
    answer: string;
    reviewItemId: string;
    roadmapId?: string;
  }) =>
    request<AnswerResultDto>("/api/today/recall", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  submitTeachBack: (input: { answer: string; roadmapId?: string }) =>
    request<AnswerResultDto>("/api/today/teach-back", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  submitApplication: (input: { answer: string; roadmapId?: string }) =>
    request<AnswerResultDto>("/api/today/application", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  submitSelfCheck: (input: {
    answerId: string;
    passed: boolean;
    roadmapId?: string;
  }) =>
    request<AnswerResultDto>("/api/today/self-check", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  getChatMessages: async () =>
    (await request<{ messages: ChatMessageDto[] }>("/api/chat/messages"))
      .messages,

  getProposals: async (roadmapId?: string) => {
    const params = new URLSearchParams({ status: "pending" });
    if (roadmapId) {
      params.set("roadmapId", roadmapId);
    }
    return (
      await request<{ proposals: RoadmapProposalDto[] }>(
        `/api/roadmap/proposals?${params.toString()}`
      )
    ).proposals;
  },

  approveProposal: (id: string) =>
    request<{ proposal: RoadmapProposalDto; roadmap: RoadmapDto | null }>(
      `/api/roadmap/proposals/${encodeURIComponent(id)}/approve`,
      { method: "POST" }
    ),

  rejectProposal: async (id: string) =>
    (
      await request<{ proposal: RoadmapProposalDto }>(
        `/api/roadmap/proposals/${encodeURIComponent(id)}/reject`,
        { method: "POST" }
      )
    ).proposal,
};

function parseSseBlock(block: string): ChatStreamEvent | null {
  for (const line of block.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data: ")) {
      continue;
    }
    try {
      return JSON.parse(trimmed.slice(6)) as ChatStreamEvent;
    } catch {
      return null;
    }
  }
  return null;
}

export async function streamChat(
  message: string,
  onEvent: (event: ChatStreamEvent) => void,
  context?: TutorChatContextDto | null
): Promise<void> {
  let response: Response;
  try {
    response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(context ? { message, context } : { message }),
    });
  } catch (error) {
    throw new ApiError(
      "network_error",
      "Tidak dapat terhubung ke server. Periksa koneksi lalu coba lagi.",
      0,
      undefined,
      { cause: error }
    );
  }
  if (!response.ok) {
    const text = await response.text();
    let parsed: { error?: { code?: string; message?: string } } | null = null;
    try {
      parsed = JSON.parse(text) as {
        error?: { code?: string; message?: string };
      };
    } catch {
      parsed = null;
    }
    throw new ApiError(
      parsed?.error?.code ?? "http_error",
      parsed?.error?.message ?? `Permintaan gagal (${response.status}).`,
      response.status
    );
  }
  if (!response.body) {
    throw new ApiError("empty_response", "Server tidak mengirim stream.", 500);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      // biome-ignore lint/performance/noAwaitInLoops: membaca stream chat berurutan per chunk
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const event = parseSseBlock(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary + 2);
        if (event) {
          onEvent(event);
        }
        boundary = buffer.indexOf("\n\n");
      }
    }
    const tail = parseSseBlock(buffer);
    if (tail) {
      onEvent(tail);
    }
  } finally {
    reader.releaseLock();
  }
}

export function notifyUsageChanged(): void {
  window.dispatchEvent(new Event(USAGE_CHANGED_EVENT));
}
