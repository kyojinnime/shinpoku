import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicProvider } from "../src/shared/settings";
import type { AIStreamEvent } from "../src/worker/services/ai";
import { AIError, generateAI, streamAI } from "../src/worker/services/ai";
import { recordUsage } from "../src/worker/services/usage";
import { resetDatabase } from "./reset-db";

const API = "http://example.com/api";

beforeEach(resetDatabase);

afterEach(() => {
  vi.restoreAllMocks();
});

async function createProvider(
  body: Record<string, unknown>
): Promise<PublicProvider> {
  const res = await SELF.fetch(`${API}/providers`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Provider",
      protocol: "openai",
      baseUrl: "https://opencode.ai/inference/go/openai/v1",
      model: "model-a",
      apiKey: "sk-key-a",
      priceIn: 1,
      priceOut: 2,
      ...body,
    }),
  });
  expect(res.status).toBe(201);
  const { provider } = (await res.json()) as { provider: PublicProvider };
  return provider;
}

async function setSettings(body: Record<string, unknown>): Promise<void> {
  const res = await SELF.fetch(`${API}/settings`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(200);
}

interface HttpCall {
  body: Record<string, unknown>;
  headers: Record<string, string>;
  url: string;
}

type FetchHandler = (
  url: string,
  call: HttpCall
) => Response | Promise<Response>;

function mockFetch(handler: FetchHandler): {
  calls: HttpCall[];
  spy: ReturnType<typeof vi.spyOn<typeof globalThis, "fetch">>;
} {
  const calls: HttpCall[] = [];
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation((input, init) => {
      const url = toUrl(input);
      const call: HttpCall = {
        url,
        headers: Object.fromEntries(new Headers(init?.headers).entries()),
        body:
          typeof init?.body === "string"
            ? (JSON.parse(init.body) as Record<string, unknown>)
            : {},
      };
      calls.push(call);
      return Promise.resolve(handler(url, call));
    });
  return { calls, spy };
}

function toUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function chatOk(
  content: string,
  promptTokens = 100,
  completionTokens = 50
): Response {
  return jsonResponse({
    choices: [{ message: { content } }],
    usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens },
  });
}

const BASIC_OPTIONS = {
  purpose: "session" as const,
  messages: [{ role: "user" as const, content: "Halo" }],
};

describe("router AI: pemilihan provider & fallback", () => {
  it("memakai provider aktif lebih dulu, mencatat usage, dan memakai session id stabil", async () => {
    const active = await createProvider({
      name: "Aktif",
      priority: 1,
      priceIn: 1,
      priceOut: 2,
    });
    await createProvider({
      name: "Cadangan",
      model: "model-b",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: "sk-key-b",
      priority: 99,
    });

    const { calls } = mockFetch(() => chatOk("Jawaban", 100, 50));
    const first = await generateAI(env, BASIC_OPTIONS);
    expect(first.providerId).toBe(active.id);
    expect(first.providerName).toBe("Aktif");
    expect(first.text).toBe("Jawaban");
    expect(first.tokensIn).toBe(100);
    expect(first.tokensOut).toBe(50);
    // 100 * 1 + 50 * 2 = 200 micros
    expect(first.costMicros).toBe(200);
    expect(first.budget.spentMicros).toBe(200);
    expect(first.warning).toBeNull();

    const session = await env.DB.prepare(
      "SELECT value FROM settings WHERE key = 'client_session_id'"
    ).first<{ value: string }>();
    expect(session?.value).toBeTruthy();
    expect(calls[0].url).toBe(
      "https://opencode.ai/inference/go/openai/v1/chat/completions"
    );
    expect(calls[0].headers["user-agent"]).toBe("shinpoku/0.1");
    expect(calls[0].headers["x-opencode-session"]).toBe(session?.value);

    const second = await generateAI(env, BASIC_OPTIONS);
    expect(calls).toHaveLength(2);
    expect(calls[1].headers["x-opencode-session"]).toBe(session?.value);
    expect(second.providerId).toBe(active.id);

    const usageRows = await env.DB.prepare(
      "SELECT purpose, model, tokens_in, tokens_out, cost_micros, estimated, provider_id FROM usage_records ORDER BY created_at ASC"
    ).all<{
      purpose: string;
      model: string;
      tokens_in: number;
      tokens_out: number;
      cost_micros: number;
      estimated: number;
      provider_id: string;
    }>();
    expect(usageRows.results).toHaveLength(2);
    expect(usageRows.results[0]).toMatchObject({
      purpose: "session",
      model: "model-a",
      tokens_in: 100,
      tokens_out: 50,
      cost_micros: 200,
      estimated: 0,
      provider_id: active.id,
    });
  });

  it("fallback ke provider berikutnya saat provider aktif gagal (503)", async () => {
    await createProvider({ name: "Utama" });
    const backup = await createProvider({
      name: "Cadangan",
      model: "model-b",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: "sk-key-b",
      priority: 50,
      priceIn: 2,
      priceOut: 3,
    });

    const { calls } = mockFetch((url) =>
      url.startsWith("https://opencode.ai")
        ? jsonResponse({ error: { message: "Service unavailable" } }, 503)
        : chatOk("Dari cadangan", 10, 5)
    );

    const result = await generateAI(env, BASIC_OPTIONS);
    expect(result.providerId).toBe(backup.id);
    expect(result.providerName).toBe("Cadangan");
    expect(result.text).toBe("Dari cadangan");
    // 10 * 2 + 5 * 3 = 35 micros
    expect(result.costMicros).toBe(35);
    expect(calls.map((call) => call.url)).toEqual([
      "https://opencode.ai/inference/go/openai/v1/chat/completions",
      "https://openrouter.ai/api/v1/chat/completions",
    ]);

    const row = await env.DB.prepare(
      "SELECT provider_id, cost_micros FROM usage_records"
    ).first<{ provider_id: string; cost_micros: number }>();
    expect(row).toEqual({ provider_id: backup.id, cost_micros: 35 });
  });

  it("melewati provider nonaktif dan provider tanpa API key", async () => {
    const active = await createProvider({ name: "Aktif" });
    await createProvider({
      name: "Nonaktif",
      enabled: false,
      priority: 100,
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: "sk-key-off",
    });
    await createProvider({
      name: "Tanpa key",
      priority: 90,
      baseUrl: "https://api.anthropic.com",
      apiKey: "",
    });

    const { calls } = mockFetch(() => chatOk("ok", 1, 1));
    const result = await generateAI(env, BASIC_OPTIONS);
    expect(result.providerId).toBe(active.id);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("opencode.ai");
  });

  it("gagal jelas saat belum ada provider atau semua provider gagal", async () => {
    await expect(generateAI(env, BASIC_OPTIONS)).rejects.toMatchObject({
      name: "AIError",
      code: "no_provider",
      status: 400,
    });

    await createProvider({ name: "Utama" });
    await createProvider({
      name: "Cadangan",
      model: "model-b",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: "sk-key-b",
    });
    mockFetch(() => jsonResponse({ error: { message: "boom" } }, 500));

    try {
      await generateAI(env, BASIC_OPTIONS);
      expect.unreachable("seharusnya gagal");
    } catch (error) {
      expect(error).toBeInstanceOf(AIError);
      const aiError = error as AIError;
      expect(aiError.code).toBe("all_providers_failed");
      expect(aiError.status).toBe(502);
      const details = aiError.details as {
        attempts: Array<{ code: string; providerId: string }>;
      };
      expect(details.attempts).toHaveLength(2);
      expect(details.attempts.every((item) => item.code === "http_500")).toBe(
        true
      );

      // Setelah semua gagal, usage tidak dicatat & fallback berikutnya tetap dicoba.
      const recent = await env.DB.prepare(
        "SELECT COUNT(*) AS total FROM usage_records"
      ).first<{ total: number }>();
      expect(recent?.total).toBe(0);
    }
  });
});

describe("budget guard di router AI", () => {
  it("memberi peringatan di 80% tetapi tetap memanggil provider", async () => {
    await createProvider({ name: "Utama" });
    await setSettings({ budgetCapUsd: 0.001 }); // 1000 micros
    await recordUsage(env.DB, {
      purpose: "chat",
      providerId: null,
      model: "lama",
      tokensIn: 800,
      tokensOut: 0,
      estimated: false,
      priceIn: 1,
      priceOut: 0,
    });
    mockFetch(() => chatOk("ok", 50, 10)); // cost = 50*1 + 10*2 = 70 micros

    const result = await generateAI(env, BASIC_OPTIONS);
    expect(result.costMicros).toBe(70);
    expect(result.budget.spentMicros).toBe(870);
    expect(result.budget.level).toBe("warning");
    expect(result.warning).toContain("80%");
    expect(result.warning).toContain("87%");
  });

  it("memblokir panggilan AI di 100% tanpa menghubungi provider", async () => {
    await createProvider({ name: "Utama" });
    await setSettings({ budgetCapUsd: 0.001 });
    await recordUsage(env.DB, {
      purpose: "chat",
      providerId: null,
      model: "lama",
      tokensIn: 1000,
      tokensOut: 0,
      estimated: false,
      priceIn: 1,
      priceOut: 0,
    });
    const { spy } = mockFetch(() => chatOk("tidak boleh dipanggil"));

    await expect(generateAI(env, BASIC_OPTIONS)).rejects.toMatchObject({
      name: "AIError",
      code: "budget_exceeded",
      status: 402,
    });
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("streamAI", () => {
  it("fallback sebelum ada delta, lalu stream & catat usage", async () => {
    await createProvider({ name: "Utama" });
    const backup = await createProvider({
      name: "Cadangan",
      model: "model-b",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: "sk-key-b",
      priceIn: 2,
      priceOut: 1,
    });

    const sse = [
      'data: {"choices":[{"delta":{"content":"Hai"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"!"}}]}\n\n',
      'data: {"choices":[],"usage":{"prompt_tokens":30,"completion_tokens":10}}\n\n',
      "data: [DONE]\n\n",
    ].join("");

    mockFetch((url) =>
      url.startsWith("https://opencode.ai")
        ? jsonResponse({ error: { message: "down" } }, 503)
        : new Response(sse, {
            status: 200,
            headers: { "content-type": "text/event-stream" },
          })
    );

    const events: AIStreamEvent[] = [];
    for await (const event of streamAI(env, BASIC_OPTIONS)) {
      events.push(event);
    }
    expect(events).toEqual([
      { type: "delta", text: "Hai" },
      { type: "delta", text: "!" },
      expect.objectContaining({
        type: "done",
        result: expect.objectContaining({
          providerId: backup.id,
          text: "Hai!",
          tokensIn: 30,
          tokensOut: 10,
          costMicros: 70, // 30 * 2 + 10 * 1
        }),
      }),
    ]);

    const row = await env.DB.prepare(
      "SELECT provider_id, cost_micros, tokens_in, tokens_out FROM usage_records"
    ).first<{
      provider_id: string;
      cost_micros: number;
      tokens_in: number;
      tokens_out: number;
    }>();
    expect(row).toEqual({
      provider_id: backup.id,
      cost_micros: 70,
      tokens_in: 30,
      tokens_out: 10,
    });
  });

  it("stream yang terputus setelah delta tidak fallback diam-diam", async () => {
    await createProvider({ name: "Utama" });
    await createProvider({
      name: "Cadangan",
      model: "model-b",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: "sk-key-b",
    });
    const sse = [
      'data: {"choices":[{"delta":{"content":"Hai"}}]}\n\n',
      'data: {"error":{"message":"putus"}}\n\n',
    ].join("");
    const { spy } = mockFetch(
      () =>
        new Response(sse, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        })
    );

    const received: string[] = [];
    await expect(
      (async () => {
        for await (const event of streamAI(env, BASIC_OPTIONS)) {
          if (event.type === "delta") {
            received.push(event.text);
          }
        }
      })()
    ).rejects.toMatchObject({
      name: "AIError",
      code: "stream_interrupted",
      status: 502,
    });
    expect(received).toEqual(["Hai"]);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
