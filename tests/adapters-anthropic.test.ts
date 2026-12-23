import { afterEach, describe, expect, it, vi } from "vitest";
import { anthropicAdapter } from "../src/worker/adapters/anthropic";
import type {
  AdapterProvider,
  AdapterRequest,
  AdapterStreamEvent,
} from "../src/worker/adapters/types";
import { AdapterError } from "../src/worker/adapters/types";

const provider: AdapterProvider = {
  id: "prov-ant",
  name: "Anthropic API",
  protocol: "anthropic",
  baseUrl: "https://api.anthropic.com",
  model: "claude-test",
  apiKey: "sk-ant-test",
};

const request: AdapterRequest = {
  messages: [
    { role: "system", content: "Kamu tutor." },
    { role: "system", content: "Jawab singkat." },
    { role: "user", content: "Halo" },
  ],
  sessionId: "sess-ant",
  maxTokens: 300,
};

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

describe("adapter Anthropic Messages", () => {
  it("non-stream mengirim system terpisah, header wajib, dan mengembalikan usage", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({
        content: [
          { type: "text", text: "Halo " },
          { type: "text", text: "dunia" },
        ],
        usage: { input_tokens: 12, output_tokens: 5 },
      })
    );

    const result = await anthropicAdapter.generate(request, provider);
    expect(result).toEqual({
      text: "Halo dunia",
      tokensIn: 12,
      tokensOut: 5,
      estimated: false,
    });

    const [captured] = capturedRequests(spy);
    expect(captured.url).toBe("https://api.anthropic.com/v1/messages");
    expect(captured.headers["x-api-key"]).toBe("sk-ant-test");
    expect(captured.headers.authorization).toBe("Bearer sk-ant-test");
    expect(captured.headers["anthropic-version"]).toBe("2026-10-21");
    expect(captured.headers["user-agent"]).toBe("shinpoku/0.1");
    expect(captured.body).toMatchObject({
      model: "claude-test",
      max_tokens: 300,
      stream: false,
      system: "Kamu tutor.\n\nJawab singkat.",
      messages: [{ role: "user", content: "Halo" }],
    });
  });

  it("stream mengurai message_start, content_block_delta, dan message_delta", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        sseResponse([
          'event: message_start\ndata: {"type":"message_start","message":{"id":"m1","usage":{"input_tokens":21,"output_tokens":1}}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hai"}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"!"}}\n\n',
          'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":6}}\n\n',
          'event: message_stop\ndata: {"type":"message_stop"}\n\n',
        ])
      );

    const { deltas, done } = await collectStream(
      anthropicAdapter.generateStream(request, provider)
    );
    expect(deltas).toEqual(["Hai", "!"]);
    expect(done?.usage).toEqual({
      tokensIn: 21,
      tokensOut: 6,
      estimated: false,
    });
    const [captured] = capturedRequests(spy);
    expect(captured.body.stream).toBe(true);
  });

  it("stream tanpa usage memakai estimasi token", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      sseResponse([
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hai"}}\n\n',
        'event: message_stop\ndata: {"type":"message_stop"}\n\n',
      ])
    );

    const { deltas, done } = await collectStream(
      anthropicAdapter.generateStream(request, provider)
    );
    expect(deltas).toEqual(["Hai"]);
    expect(done?.usage.estimated).toBe(true);
    expect(done?.usage.tokensIn).toBeGreaterThan(0);
  });

  it("event error overloaded_error di stream dilempar sebagai AdapterError retryable", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      sseResponse([
        'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n',
      ])
    );
    try {
      await collectStream(anthropicAdapter.generateStream(request, provider));
      expect.unreachable("seharusnya gagal");
    } catch (error) {
      expect(error).toBeInstanceOf(AdapterError);
      const adapterError = error as AdapterError;
      expect(adapterError.code).toBe("overloaded_error");
      expect(adapterError.status).toBe(529);
      expect(adapterError.retryable).toBe(true);
    }
  });

  it("memetakan error HTTP non-stream ke AdapterError", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        { type: "error", error: { type: "api_error", message: "boom" } },
        500
      )
    );
    await expect(
      anthropicAdapter.generate(request, provider)
    ).rejects.toMatchObject({
      code: "http_500",
      status: 500,
      retryable: true,
      providerId: "prov-ant",
    });
  });

  it("menormalkan base URL OpenCode Anthropic (/v1 → /v1/messages)", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({
        content: [{ type: "text", text: "ok" }],
        usage: { input_tokens: 1, output_tokens: 1 },
      })
    );
    await anthropicAdapter.generate(request, {
      ...provider,
      baseUrl: "https://opencode.ai/inference/anthropic/v1",
    });
    expect(capturedRequests(spy)[0].url).toBe(
      "https://opencode.ai/inference/anthropic/v1/messages"
    );
  });
});
