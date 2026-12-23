import { afterEach, describe, expect, it, vi } from "vitest";
import { openaiAdapter } from "../src/worker/adapters/openai";
import type {
  AdapterProvider,
  AdapterRequest,
  AdapterStreamEvent,
} from "../src/worker/adapters/types";
import { AdapterError } from "../src/worker/adapters/types";

const provider: AdapterProvider = {
  id: "prov-1",
  name: "OpenCode Go",
  protocol: "openai",
  baseUrl: "https://opencode.ai/inference/go/openai/v1",
  model: "kimi-k3",
  apiKey: "sk-test-key",
};

const request: AdapterRequest = {
  messages: [
    { role: "system", content: "Jadi tutor yang teliti." },
    { role: "user", content: "Apa itu mapped types?" },
  ],
  sessionId: "sess-123",
  maxTokens: 256,
  temperature: 0.2,
};

interface CapturedRequest {
  body: Record<string, unknown>;
  headers: Record<string, string>;
  url: string;
}

function capturedRequests(
  spy: ReturnType<typeof vi.spyOn<typeof globalThis, "fetch">>
): CapturedRequest[] {
  return spy.mock.calls.map((call) => {
    const [input, init] = call as [RequestInfo | URL, RequestInit | undefined];
    const url = toUrl(input);
    return {
      url,
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
    };
  });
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

function sseResponse(chunks: string[]): Response {
  return new Response(chunks.join(""), {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

async function collectStream(
  stream: AsyncGenerator<AdapterStreamEvent, void, void>
): Promise<{
  deltas: string[];
  done?: Extract<AdapterStreamEvent, { type: "done" }>;
}> {
  const deltas: string[] = [];
  let done: Extract<AdapterStreamEvent, { type: "done" }> | undefined;
  for await (const event of stream) {
    if (event.type === "delta") {
      deltas.push(event.text);
    } else {
      done = event;
    }
  }
  return { deltas, done };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("adapter OpenAI-compatible", () => {
  it("non-stream mengembalikan teks + usage dan mengirim header wajib", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({
        choices: [{ message: { content: "Mapped types adalah..." } }],
        usage: { prompt_tokens: 17, completion_tokens: 8 },
      })
    );

    const result = await openaiAdapter.generate(request, provider);
    expect(result).toEqual({
      text: "Mapped types adalah...",
      tokensIn: 17,
      tokensOut: 8,
      estimated: false,
    });

    const [captured] = capturedRequests(spy);
    expect(captured.url).toBe(
      "https://opencode.ai/inference/go/openai/v1/chat/completions"
    );
    expect(captured.headers.authorization).toBe("Bearer sk-test-key");
    expect(captured.headers["user-agent"]).toBe("shinpoku/0.1");
    expect(captured.headers["x-opencode-session"]).toBe("sess-123");
    expect(captured.body).toMatchObject({
      model: "kimi-k3",
      stream: false,
      max_tokens: 256,
      temperature: 0.2,
      messages: request.messages,
    });
  });

  it("stream menghasilkan delta berurutan dan usage aktual dari chunk terakhir", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        sseResponse([
          'data: {"choices":[{"delta":{"content":"Halo"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":" dunia"}}]}\n\n',
          'data: {"choices":[],"usage":{"prompt_tokens":14,"completion_tokens":3}}\n\n',
          "data: [DONE]\n\n",
        ])
      );

    const { deltas, done } = await collectStream(
      openaiAdapter.generateStream(request, provider)
    );
    expect(deltas).toEqual(["Halo", " dunia"]);
    expect(done?.usage).toEqual({
      tokensIn: 14,
      tokensOut: 3,
      estimated: false,
    });
    const [captured] = capturedRequests(spy);
    expect(captured.body.stream).toBe(true);
    expect(captured.body.stream_options).toEqual({ include_usage: true });
  });

  it("stream tanpa usage memakai estimasi token", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      sseResponse([
        'data: {"choices":[{"delta":{"content":"Halo"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":" dunia"}}]}\n\n',
        "data: [DONE]\n\n",
      ])
    );

    const { deltas, done } = await collectStream(
      openaiAdapter.generateStream(request, provider)
    );
    expect(deltas).toEqual(["Halo", " dunia"]);
    expect(done?.usage.estimated).toBe(true);
    expect(done?.usage.tokensIn).toBeGreaterThan(0);
    expect(done?.usage.tokensOut).toBeGreaterThan(0);
  });

  it("memetakan error HTTP 401 dan 429 ke AdapterError terstruktur", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: "Invalid API key" } }, 401)
      )
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { message: "Rate limited", code: "rate_limit" } },
          429
        )
      );

    await expect(
      openaiAdapter.generate(request, provider)
    ).rejects.toMatchObject({
      name: "AdapterError",
      code: "auth_error",
      status: 401,
      retryable: false,
      providerId: "prov-1",
    });

    try {
      await openaiAdapter.generate(request, provider);
      expect.unreachable("seharusnya gagal");
    } catch (error) {
      expect(error).toBeInstanceOf(AdapterError);
      const adapterError = error as AdapterError;
      expect(adapterError.status).toBe(429);
      expect(adapterError.code).toBe("http_429");
      expect(adapterError.retryable).toBe(true);
      expect(adapterError.message).toContain("Rate limited");
    }
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("memetakan kegagalan jaringan ke AdapterError retryable tanpa status", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(
      new Error("connect ECONNREFUSED")
    );

    await expect(
      openaiAdapter.generate(request, provider)
    ).rejects.toMatchObject({
      code: "network_error",
      retryable: true,
      status: null,
    });
  });

  it("error di tengah stream dilempar sebagai AdapterError", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      sseResponse(['data: {"error":{"message":"upstream error"}}\n\n'])
    );
    await expect(
      collectStream(openaiAdapter.generateStream(request, provider))
    ).rejects.toMatchObject({
      code: "stream_error",
      retryable: true,
      providerId: "prov-1",
    });
  });

  it("menerima base URL yang sudah diakhiri /chat/completions", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({
        choices: [{ message: { content: "ok" } }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      })
    );
    const result = await openaiAdapter.generate(request, {
      ...provider,
      baseUrl: "https://opencode.ai/inference/go/openai/v1/chat/completions",
    });
    expect(result.text).toBe("ok");
    expect(capturedRequests(spy)[0].url).toBe(
      "https://opencode.ai/inference/go/openai/v1/chat/completions"
    );
  });
});
