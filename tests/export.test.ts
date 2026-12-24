import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase } from "./reset-db";

const API = "http://example.com/api";

beforeEach(resetDatabase);

const DOMAIN_TABLES = [
  "goals",
  "roadmaps",
  "concepts",
  "concept_lessons",
  "concept_prerequisites",
  "sources",
  "concept_sources",
  "sessions",
  "review_items",
  "session_answers",
  "chat_messages",
  "roadmap_proposals",
  "usage_records",
];

describe("GET /api/export", () => {
  it("menyertakan semua tabel domain (array kosong bila kosong) + settings non-secret", async () => {
    const res = await SELF.fetch(`${API}/export`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("content-disposition")).toContain(
      'attachment; filename="shinpoku-export-'
    );
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-security-policy")).toContain(
      "default-src 'self'"
    );
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.format).toBe("shinpoku-export-v1");
    expect(typeof body.exportedAt).toBe("string");
    for (const table of DOMAIN_TABLES) {
      expect(Array.isArray(body[table]), table).toBe(true);
    }
    expect(body.settings).toEqual({
      budget_cap_usd: "5",
      timezone: "Asia/Jakarta",
    });

    await env.DB.prepare(
      "INSERT INTO chat_messages (id, channel, role, content) VALUES ('m1', 'telegram', 'user', 'halo')"
    ).run();
    await env.DB.prepare(
      "INSERT INTO settings (key, value) VALUES ('chat_summary', 'ringkas')"
    ).run();
    const populated = (await (
      await SELF.fetch(`${API}/export`)
    ).json()) as Record<string, unknown>;
    expect(populated.chat_messages).toEqual([
      {
        channel: "telegram",
        content: "halo",
        created_at: expect.any(String),
        id: "m1",
        role: "user",
        sources: "[]",
      },
    ]);
    expect(populated.settings).toMatchObject({
      budget_cap_usd: "5",
      chat_summary: "ringkas",
      timezone: "Asia/Jakarta",
    });
  });

  it("tidak pernah memuat ciphertext/raw API key, token, atau secret", async () => {
    const rawKey = "sk-super-secret-provider-key-123";
    const rawTavily = "tvly-super-secret-tavily";
    const providerRes = await SELF.fetch(`${API}/providers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Provider Uji",
        protocol: "openai",
        baseUrl: "https://opencode.ai/inference/go/openai/v1",
        model: "deepseek-v4.1-flash",
        apiKey: rawKey,
      }),
    });
    expect(providerRes.status).toBe(201);
    const settingsRes = await SELF.fetch(`${API}/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tavilyKey: rawTavily }),
    });
    expect(settingsRes.status).toBe(200);

    const res = await SELF.fetch(`${API}/export`);
    const text = await res.text();
    expect(text).not.toContain(rawKey);
    expect(text).not.toContain(rawTavily);
    expect(text).not.toContain("api_key_enc");
    expect(text).not.toContain("tavily_key_enc");
    expect(text).not.toContain("_enc");
    expect(text).not.toContain(env.APP_SECRET);
    expect(text).not.toContain(env.INTEGRATION_TOKEN);

    const body = JSON.parse(text) as {
      providers: Record<string, unknown>[];
      settings: Record<string, string>;
    };
    expect(body.providers).toHaveLength(1);
    expect(body.providers[0]).toMatchObject({
      name: "Provider Uji",
      model: "deepseek-v4.1-flash",
    });
    expect(body.providers[0]).not.toHaveProperty("api_key_enc");
    expect(Object.keys(body.settings).sort()).toEqual([
      "active_provider_id",
      "budget_cap_usd",
      "timezone",
    ]);
  });
});
