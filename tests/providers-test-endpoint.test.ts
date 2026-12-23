import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ProviderTestResult,
  PublicProvider,
} from "../src/shared/settings";
import { resetDatabase } from "./reset-db";

const API = "http://example.com/api";

beforeEach(resetDatabase);

afterEach(() => {
  vi.restoreAllMocks();
});

async function createProvider(
  body: Record<string, unknown> = {}
): Promise<PublicProvider> {
  const res = await SELF.fetch(`${API}/providers`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "OpenCode Go",
      protocol: "openai",
      baseUrl: "https://opencode.ai/inference/go/openai/v1",
      model: "kimi-k3",
      apiKey: "sk-test-key-1234",
      priceIn: 1,
      priceOut: 2,
      ...body,
    }),
  });
  expect(res.status).toBe(201);
  const { provider } = (await res.json()) as { provider: PublicProvider };
  return provider;
}

function postTest(id: string) {
  return SELF.fetch(`${API}/providers/${id}/test`, { method: "POST" });
}

describe("POST /api/providers/:id/test", () => {
  it("sukses: mencatat usage purpose 'test' dan mengirim header stabil", async () => {
    const provider = await createProvider();
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce((_input, init) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(body.max_tokens).toBe(64);
        const headers = new Headers(init?.headers);
        expect(headers.get("user-agent")).toBe("shinpoku/0.1");
        expect(headers.get("x-opencode-session")).toBeTruthy();
        expect(headers.get("authorization")).toBe("Bearer sk-test-key-1234");
        return Promise.resolve(
          new Response(
            JSON.stringify({
              choices: [{ message: { content: "OK" } }],
              usage: { prompt_tokens: 20, completion_tokens: 3 },
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        );
      });

    const res = await postTest(provider.id);
    expect(res.status).toBe(200);
    const { result } = (await res.json()) as { result: ProviderTestResult };
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.reply).toBe("OK");
    expect(result.usage).toEqual({
      tokensIn: 20,
      tokensOut: 3,
      estimated: false,
    });
    // 20 * 1 + 3 * 2 = 26 micros
    expect(result.costMicros).toBe(26);
    expect(result.budget.spentUsd).toBeCloseTo(0.000_026, 9);

    const row = await env.DB.prepare(
      "SELECT purpose, provider_id, tokens_in, tokens_out, cost_micros FROM usage_records"
    ).first<{
      purpose: string;
      provider_id: string;
      tokens_in: number;
      tokens_out: number;
      cost_micros: number;
    }>();
    expect(row).toEqual({
      purpose: "test",
      provider_id: provider.id,
      tokens_in: 20,
      tokens_out: 3,
      cost_micros: 26,
    });

    const session = await env.DB.prepare(
      "SELECT value FROM settings WHERE key = 'client_session_id'"
    ).first<{ value: string }>();
    expect(session?.value).toBeTruthy();

    // Panggilan kedua memakai session id yang sama.
    spy.mockImplementationOnce((_input, init) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("x-opencode-session")).toBe(session?.value);
      return Promise.resolve(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "OK" } }],
            usage: { prompt_tokens: 20, completion_tokens: 3 },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      );
    });
    const second = await postTest(provider.id);
    expect(second.status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("provider menolak (401): hasil ok:false jelas, tanpa mencatat usage", async () => {
    const provider = await createProvider();
    vi.spyOn(globalThis, "fetch").mockImplementationOnce(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({ error: { message: "Invalid API key" } }),
          {
            status: 401,
            headers: { "content-type": "application/json" },
          }
        )
      )
    );

    const res = await postTest(provider.id);
    expect(res.status).toBe(200);
    const { result } = (await res.json()) as { result: ProviderTestResult };
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error).toMatchObject({
      code: "auth_error",
      message: "Invalid API key",
      status: 401,
    });
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);

    const count = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM usage_records"
    ).first<{ total: number }>();
    expect(count?.total).toBe(0);
  });

  it("provider tanpa API key → 400 provider_no_key", async () => {
    const provider = await createProvider({ apiKey: "" });
    const res = await postTest(provider.id);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("provider_no_key");
  });

  it("id tidak dikenal → 404 provider_not_found", async () => {
    const res = await postTest("tidak-ada");
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "provider_not_found"
    );
  });

  it("budget habis → 402 budget_exceeded tanpa memanggil provider", async () => {
    const provider = await createProvider({ priceIn: 1, priceOut: 1 });
    await env.DB.prepare(
      "UPDATE settings SET value = '0.00001' WHERE key = 'budget_cap_usd'"
    ).run(); // cap 10 micros
    await env.DB.prepare(
      "INSERT INTO usage_records (id, purpose, provider_id, model, tokens_in, tokens_out, cost_micros, estimated, created_at) VALUES (?, 'chat', NULL, 'm', 10, 0, 10, 0, ?)"
    )
      .bind(crypto.randomUUID(), new Date().toISOString())
      .run();

    const spy = vi.spyOn(globalThis, "fetch");
    const res = await postTest(provider.id);
    expect(res.status).toBe(402);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "budget_exceeded"
    );
    expect(spy).not.toHaveBeenCalled();
  });

  it("provider nonaktif tetap bisa dites (sebelum diaktifkan)", async () => {
    const provider = await createProvider({ enabled: false });
    vi.spyOn(globalThis, "fetch").mockImplementationOnce(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "OK" } }],
            usage: { prompt_tokens: 5, completion_tokens: 1 },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );
    const res = await postTest(provider.id);
    expect(res.status).toBe(200);
    const { result } = (await res.json()) as { result: ProviderTestResult };
    expect(result.ok).toBe(true);
  });
});
