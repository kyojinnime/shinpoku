import type {
  CreateGoalResult,
  GoalDto,
  GoalInput,
  RoadmapDto,
} from "../../shared/roadmap";
import type { AnswerResultDto, TodayResponse } from "../../shared/session";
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

  getRoadmap: async () =>
    (await request<{ roadmap: RoadmapDto }>("/api/roadmap")).roadmap,

  createGoal: (input: GoalInput) =>
    request<CreateGoalResult>("/api/goals", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  getToday: () => request<TodayResponse>("/api/today"),

  submitRecall: (input: { answer: string; reviewItemId: string }) =>
    request<AnswerResultDto>("/api/today/recall", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  submitTeachBack: (input: { answer: string }) =>
    request<AnswerResultDto>("/api/today/teach-back", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  submitSelfCheck: (input: { answerId: string; passed: boolean }) =>
    request<AnswerResultDto>("/api/today/self-check", {
      method: "POST",
      body: JSON.stringify(input),
    }),
};

export function notifyUsageChanged(): void {
  window.dispatchEvent(new Event(USAGE_CHANGED_EVENT));
}
