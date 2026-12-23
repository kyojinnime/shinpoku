import { afterEach, describe, expect, it, vi } from "vitest";
import { anthropicAdapter } from "../src/worker/adapters/anthropic";
import { openaiAdapter } from "../src/worker/adapters/openai";
import type {
  AdapterProvider,
  AdapterRequest,
  AdapterStreamEvent,
  ToolDefinition,
} from "../src/worker/adapters/types";

const tools: ToolDefinition[] = [
  {
    name: "search_web",
    description: "Cari di web",
    parameters: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
  },
];

const request: AdapterRequest = {
  messages: [{ role: "user", content: "Cari info" }],
  sessionId: "sess-tools",
  tools,
};

const openaiProvider: AdapterProvider = {
  id: "p-openai",
  name: "OpenAI",
  protocol: "openai",
  baseUrl: "https://contoh.test/v1",
  model: "m",
  apiKey: "k",
};

const anthropicProvider: AdapterProvider = {
  id: "p-anthropic",
  name: "Anthropic",
  protocol: "anthropic",
  baseUrl: "https://contoh.test",
  model: "m",
  apiKey: "k",
};

afterEach(() => {
  vi.restoreAllMocks();
});

async function collect(
  stream: AsyncGenerator<AdapterStreamEvent, void, void>
): Promise<{ deltas: string[]; toolCalls?: unknown }> {
  const deltas: string[] = [];
  let toolCalls: unknown;
  for await (const event of stream) {
    if (event.type === "delta") {
      deltas.push(event.text);
    } else {
      ({ toolCalls } = event);
    }
  }
  return { deltas, toolCalls };
}

describe("tool calling adapter OpenAI-compatible", () => {
  it("non-stream: mengirim definitions dan membaca tool_calls", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockImplementationOnce(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: "",
                  tool_calls: [
                    {
                      id: "call_abc",
                      type: "function",
                      function: {
                        name: "search_web",
                        arguments: '{"query":"typescript generics"}',
                      },
                    },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );

    const result = await openaiAdapter.generate(request, openaiProvider);
    expect(result.toolCalls).toEqual([
      {
        id: "call_abc",
        name: "search_web",
        arguments: '{"query":"typescript generics"}',
      },
    ]);
    const body = JSON.parse(String(spy.mock.calls[0]?.[1]?.body)) as Record<
      string,
      unknown
    >;
    expect(body.tools).toEqual([
      {
        type: "function",
        function: {
          name: "search_web",
          description: "Cari di web",
          parameters: tools[0]?.parameters,
        },
      },
    ]);
  });

  it("stream: mengakumulasi tool_calls dari delta lalu mengirim hasil tool di pesan berikutnya", async () => {
    const chunks = [
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"search_web","arguments":"{\\"query\\":"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"generics\\"}"}}]}}]}\n\n',
      'data: {"choices":[],"usage":{"prompt_tokens":40,"completion_tokens":10}}\n\n',
      "data: [DONE]\n\n",
    ].join("");
    vi.spyOn(globalThis, "fetch").mockImplementationOnce(() =>
      Promise.resolve(
        new Response(chunks, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        })
      )
    );

    const { deltas, toolCalls } = await collect(
      openaiAdapter.generateStream(request, openaiProvider)
    );
    expect(deltas).toEqual([]);
    expect(toolCalls).toEqual([
      {
        id: "call_1",
        name: "search_web",
        arguments: '{"query":"generics"}',
      },
    ]);

    const followUp: AdapterRequest = {
      ...request,
      messages: [
        ...request.messages,
        {
          role: "assistant",
          content: "",
          toolCalls: [
            {
              id: "call_1",
              name: "search_web",
              arguments: '{"query":"generics"}',
            },
          ],
        },
        {
          role: "tool",
          toolCallId: "call_1",
          toolName: "search_web",
          content: '{"available":false}',
        },
      ],
    };
    const followUpSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce(() =>
        Promise.resolve(
          new Response(
            'data: {"choices":[{"delta":{"content":"Selesai"}}]}\n\ndata: [DONE]\n\n',
            { status: 200, headers: { "content-type": "text/event-stream" } }
          )
        )
      );
    await collect(openaiAdapter.generateStream(followUp, openaiProvider));
    const body = JSON.parse(
      String(followUpSpy.mock.calls.at(-1)?.[1]?.body)
    ) as { messages: Record<string, unknown>[] };
    expect(body.messages[1]).toMatchObject({
      role: "assistant",
      tool_calls: [
        {
          id: "call_1",
          type: "function",
          function: { name: "search_web", arguments: '{"query":"generics"}' },
        },
      ],
    });
    expect(body.messages[2]).toMatchObject({
      role: "tool",
      tool_call_id: "call_1",
      content: '{"available":false}',
    });
  });
});

describe("tool calling adapter Anthropic Messages", () => {
  it("non-stream: mengirim tools & membaca block tool_use; riwayat tool_result dipetakan", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockImplementationOnce(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            content: [
              { type: "text", text: "Saya cari dulu." },
              {
                type: "tool_use",
                id: "toolu_1",
                name: "search_web",
                input: { query: "generics" },
              },
            ],
            usage: { input_tokens: 10, output_tokens: 5 },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );

    const followUp: AdapterRequest = {
      ...request,
      messages: [
        { role: "user", content: "Cari info" },
        {
          role: "assistant",
          content: "",
          toolCalls: [
            {
              id: "toolu_1",
              name: "search_web",
              arguments: '{"query":"generics"}',
            },
          ],
        },
        { role: "tool", toolCallId: "toolu_1", content: '{"available":false}' },
        { role: "tool", toolCallId: "toolu_2", content: '{"ok":true}' },
      ],
    };
    const result = await anthropicAdapter.generate(followUp, anthropicProvider);
    expect(result.text).toBe("Saya cari dulu.");
    expect(result.toolCalls).toEqual([
      { id: "toolu_1", name: "search_web", arguments: '{"query":"generics"}' },
    ]);

    const body = JSON.parse(String(spy.mock.calls[0]?.[1]?.body)) as Record<
      string,
      unknown
    >;
    expect(body.tools).toEqual([
      {
        name: "search_web",
        description: "Cari di web",
        input_schema: tools[0]?.parameters,
      },
    ]);
    const messages = body.messages as {
      content: unknown;
      role: string;
    }[];
    expect(messages[1]).toEqual({
      role: "assistant",
      content: [
        {
          type: "tool_use",
          id: "toolu_1",
          name: "search_web",
          input: { query: "generics" },
        },
      ],
    });
    expect(messages[2]).toEqual({
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: "toolu_1",
          content: '{"available":false}',
        },
        { type: "tool_result", tool_use_id: "toolu_2", content: '{"ok":true}' },
      ],
    });
  });

  it("stream: membaca content_block_start tool_use + input_json_delta", async () => {
    const sse = [
      'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":12,"output_tokens":1}}}\n\n',
      'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_9","name":"search_web","input":{}}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"query\\":"}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"\\"abc\\"}"}}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":4}}\n\n',
      'event: message_stop\ndata: {"type":"message_stop"}\n\n',
    ].join("");
    vi.spyOn(globalThis, "fetch").mockImplementationOnce(() =>
      Promise.resolve(
        new Response(sse, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        })
      )
    );

    const { deltas, toolCalls } = await collect(
      anthropicAdapter.generateStream(request, anthropicProvider)
    );
    expect(deltas).toEqual([]);
    expect(toolCalls).toEqual([
      { id: "toolu_9", name: "search_web", arguments: '{"query":"abc"}' },
    ]);
  });
});
