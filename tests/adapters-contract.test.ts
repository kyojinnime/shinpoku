import { afterEach, describe, expect, it, vi } from "vitest";
import { anthropicAdapter } from "../src/worker/adapters/anthropic";
import { openaiAdapter } from "../src/worker/adapters/openai";
import type {
  AdapterProvider,
  AdapterRequest,
  AdapterStreamEvent,
  AIAdapter,
} from "../src/worker/adapters/types";

interface ContractCase {
  adapter: AIAdapter;
  error: () => Response;
  expectedCode: string;
  name: string;
  provider: AdapterProvider;
  request: AdapterRequest;
  stream: () => Response;
  success: () => Response;
}

const request: AdapterRequest = {
  messages: [
    { role: "system", content: "Sistem" },
    { role: "user", content: "Halo" },
  ],
  sessionId: "sess-contract",
  maxTokens: 64,
};

const cases: ContractCase[] = [
  {
    name: "openai",
    adapter: openaiAdapter,
    provider: {
      id: "p-openai",
      name: "OpenAI-compatible",
      protocol: "openai",
      baseUrl: "https://contoh.test/v1",
      model: "m",
      apiKey: "k",
    },
    request,
    success: () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "Halo" } }],
          usage: { prompt_tokens: 3, completion_tokens: 2 },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      ),
    stream: () =>
      new Response(
        [
          'data: {"choices":[{"delta":{"content":"Halo"}}]}\n\n',
          'data: {"choices":[],"usage":{"prompt_tokens":3,"completion_tokens":2}}\n\n',
          "data: [DONE]\n\n",
        ].join(""),
        { status: 200, headers: { "content-type": "text/event-stream" } }
      ),
    error: () =>
      new Response(JSON.stringify({ error: { message: "gagal" } }), {
        status: 400,
        headers: { "content-type": "application/json" },
      }),
    expectedCode: "http_400",
  },
  {
    name: "anthropic",
    adapter: anthropicAdapter,
    provider: {
      id: "p-anthropic",
      name: "Anthropic",
      protocol: "anthropic",
      baseUrl: "https://contoh.test",
      model: "m",
      apiKey: "k",
    },
    request,
    success: () =>
      new Response(
        JSON.stringify({
          content: [{ type: "text", text: "Halo" }],
          usage: { input_tokens: 3, output_tokens: 2 },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      ),
    stream: () =>
      new Response(
        [
          'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":3,"output_tokens":1}}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Halo"}}\n\n',
          'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":2}}\n\n',
          'event: message_stop\ndata: {"type":"message_stop"}\n\n',
        ].join(""),
        { status: 200, headers: { "content-type": "text/event-stream" } }
      ),
    error: () =>
      new Response(
        JSON.stringify({ type: "error", error: { message: "gagal" } }),
        { status: 400, headers: { "content-type": "application/json" } }
      ),
    expectedCode: "http_400",
  },
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(cases)("kontrak adapter: $name", (testCase) => {
  it("generate mengembalikan teks + usage seragam", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(testCase.success());
    const result = await testCase.adapter.generate(
      testCase.request,
      testCase.provider
    );
    expect(result).toEqual({
      text: "Halo",
      tokensIn: 3,
      tokensOut: 2,
      estimated: false,
    });
  });

  it("generateStream menghasilkan delta lalu done dengan usage seragam", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(testCase.stream());
    const deltas: string[] = [];
    let done: Extract<AdapterStreamEvent, { type: "done" }> | undefined;
    for await (const event of testCase.adapter.generateStream(
      testCase.request,
      testCase.provider
    )) {
      if (event.type === "delta") {
        deltas.push(event.text);
      } else {
        done = event;
      }
    }
    expect(deltas).toEqual(["Halo"]);
    expect(done?.usage).toEqual({
      tokensIn: 3,
      tokensOut: 2,
      estimated: false,
    });
  });

  it("error HTTP dipetakan dengan bentuk yang sama", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(testCase.error());
    await expect(
      testCase.adapter.generate(testCase.request, testCase.provider)
    ).rejects.toMatchObject({
      name: "AdapterError",
      code: testCase.expectedCode,
      status: 400,
      retryable: false,
      providerId: testCase.provider.id,
    });
  });
});
