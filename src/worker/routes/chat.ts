import type { MiddlewareHandler } from "hono";
import { Hono } from "hono";
import type { ChatStreamEvent } from "../../shared/chat";
import type { AppEnv } from "../env";
import { createRateLimiter } from "../lib/rate-limit";
import { chatInputSchema } from "../lib/schemas";
import { AIError } from "../services/ai";
import { listChatMessages, runChat } from "../services/chat";
import { jsonError } from "./settings";

const chatLimiter = createRateLimiter({ limit: 30, windowMs: 60_000 });

const chatRateLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  const client = c.req.header("cf-connecting-ip") ?? "local";
  const result = chatLimiter.check(client);
  if (!result.allowed) {
    c.header("Retry-After", String(result.retryAfterSeconds));
    return jsonError(
      c,
      429,
      "rate_limited",
      "Terlalu banyak pesan. Tunggu sebentar lalu coba lagi."
    );
  }
  await next();
};

export const chatRoutes = new Hono<AppEnv>();

chatRoutes.get("/messages", async (c) =>
  c.json({ messages: await listChatMessages(c.env.DB) })
);

chatRoutes.post("/", chatRateLimit, async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return jsonError(c, 400, "invalid_json", "Body JSON tidak valid");
  }
  const parsed = chatInputSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(c, 400, "validation_error", "Input tidak valid", {
      issues: parsed.error.issues,
    });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ChatStreamEvent) => {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
        );
      };
      try {
        await runChat(
          c.env,
          parsed.data.message,
          send,
          parsed.data.context ?? null
        );
      } catch (error) {
        if (error instanceof AIError) {
          send({ type: "error", code: error.code, message: error.message });
        } else {
          send({
            type: "error",
            code: "chat_error",
            message: "Terjadi kesalahan saat memproses chat.",
          });
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
});
