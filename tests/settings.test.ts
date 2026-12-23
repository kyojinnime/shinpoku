import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { PublicProvider, SettingsDto } from "../src/shared/settings";
import { decryptSecret } from "../src/worker/lib/crypto";
import { resetDatabase } from "./reset-db";

const API = "http://example.com/api";

function postJson(path: string, body: unknown) {
  return SELF.fetch(`${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function putJson(path: string, body: unknown) {
  return SELF.fetch(`${API}${path}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function getJson<T>(path: string): Promise<T> {
  const res = await SELF.fetch(`${API}${path}`);
  expect(res.status).toBe(200);
  return (await res.json()) as T;
}

const validProvider = {
  name: "OpenCode Go",
  protocol: "openai" as const,
  baseUrl: "https://opencode.ai/inference/go/openai/v1",
  model: "model-uji",
  apiKey: "sk-rahasia-super-panjang-9876",
  priceIn: 1.5,
  priceOut: 6,
  priority: 10,
};

const secondProvider = {
  name: "Anthropic API",
  protocol: "anthropic" as const,
  baseUrl: "https://api.anthropic.com",
  model: "claude-uji",
  apiKey: "sk-ant-rahasia-5555",
  priceIn: 2,
  priceOut: 10,
  priority: 5,
};

async function createProvider(body: unknown): Promise<PublicProvider> {
  const res = await postJson("/providers", body);
  expect(res.status).toBe(201);
  return ((await res.json()) as { provider: PublicProvider }).provider;
}

beforeEach(resetDatabase);

describe("settings & providers API", () => {
  it("mengembalikan settings default", async () => {
    const body = await getJson<SettingsDto>("/settings");
    expect(body).toEqual({
      activeProviderId: null,
      budgetCapUsd: 5,
      timezone: "Asia/Jakarta",
      tavilyKeySet: false,
      tavilyKeyMasked: "",
    });
  });

  it("menolak JSON rusak dan input provider tidak valid dengan 400", async () => {
    const badJson = await SELF.fetch(`${API}/providers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bukan json",
    });
    expect(badJson.status).toBe(400);
    expect(
      ((await badJson.json()) as { error: { code: string } }).error.code
    ).toBe("invalid_json");

    const cases: unknown[] = [
      { ...validProvider, baseUrl: "ftp://contoh.com" },
      { ...validProvider, baseUrl: "bukan url" },
      { ...validProvider, protocol: "lain" },
      { ...validProvider, name: "  " },
      { ...validProvider, model: "" },
      { ...validProvider, priceIn: -1 },
      { ...validProvider, priority: 1.5 },
      { ...validProvider, fieldAsing: true },
    ];
    await Promise.all(
      cases.map(async (body) => {
        const res = await postJson("/providers", body);
        expect(res.status, JSON.stringify(body)).toBe(400);
        const parsed = (await res.json()) as { error: { code: string } };
        expect(parsed.error.code).toBe("validation_error");
      })
    );
  });

  it("membuat provider, mengenkripsi key, dan tidak pernah mengembalikan plaintext", async () => {
    const res = await postJson("/providers", validProvider);
    expect(res.status).toBe(201);
    const text = await res.text();
    expect(text).not.toContain(validProvider.apiKey);
    expect(text).not.toContain("v1.");
    expect(text).not.toContain("sk-rahasia");

    const { provider } = JSON.parse(text) as { provider: PublicProvider };
    expect(provider.keySet).toBe(true);
    expect(provider.keyMasked).toBe("••••9876");
    expect(provider.isActive).toBe(true);
    expect(provider.enabled).toBe(true);
    expect(provider.priceIn).toBe(1.5);

    const row = await env.DB.prepare(
      "SELECT api_key_enc FROM ai_providers WHERE id = ?"
    )
      .bind(provider.id)
      .first<{ api_key_enc: string }>();
    expect(row?.api_key_enc.startsWith("v1.")).toBe(true);
    await expect(
      decryptSecret(row?.api_key_enc ?? "", env.APP_SECRET)
    ).resolves.toBe(validProvider.apiKey);

    const listText = await (await SELF.fetch(`${API}/providers`)).text();
    expect(listText).not.toContain(validProvider.apiKey);
    expect(listText).not.toContain("v1.");
    const listed = JSON.parse(listText) as { providers: PublicProvider[] };
    expect(listed.providers).toHaveLength(1);
    expect(listed.providers[0].id).toBe(provider.id);
  });

  it("update tanpa apiKey mempertahankan key lama; dengan apiKey menggantinya", async () => {
    const created = await createProvider(validProvider);
    const payload = {
      name: "OpenCode Go (edit)",
      protocol: "openai",
      baseUrl: validProvider.baseUrl,
      model: "model-baru",
      priceIn: 1,
      priceOut: 4,
    };

    const res1 = await putJson(`/providers/${created.id}`, payload);
    expect(res1.status).toBe(200);
    const updated1 = ((await res1.json()) as { provider: PublicProvider })
      .provider;
    expect(updated1.model).toBe("model-baru");
    expect(updated1.keyMasked).toBe("••••9876");
    expect(updated1.priceOut).toBe(4);

    const res2 = await putJson(`/providers/${created.id}`, {
      ...payload,
      apiKey: "sk-key-pengganti-4321",
    });
    expect(res2.status).toBe(200);
    const updated2 = ((await res2.json()) as { provider: PublicProvider })
      .provider;
    expect(updated2.keyMasked).toBe("••••4321");

    const missing = await putJson("/providers/tidak-ada", payload);
    expect(missing.status).toBe(404);
    expect(
      ((await missing.json()) as { error: { code: string } }).error.code
    ).toBe("provider_not_found");
  });

  it("mengaktifkan provider lain lalu menghapus provider aktif mengosongkan activeProviderId", async () => {
    const first = await createProvider(validProvider);
    const second = await createProvider({
      ...secondProvider,
      name: "Kedua",
    });
    expect(second.isActive).toBe(false);

    const activateRes = await postJson(`/providers/${second.id}/activate`, {});
    expect(activateRes.status).toBe(200);
    expect(
      ((await activateRes.json()) as { provider: PublicProvider }).provider
        .isActive
    ).toBe(true);
    expect((await getJson<SettingsDto>("/settings")).activeProviderId).toBe(
      second.id
    );

    const providers = await getJson<{ providers: PublicProvider[] }>(
      "/providers"
    );
    const activeIds = providers.providers
      .filter((item) => item.isActive)
      .map((item) => item.id);
    expect(activeIds).toEqual([second.id]);

    const deleteRes = await SELF.fetch(`${API}/providers/${second.id}`, {
      method: "DELETE",
    });
    expect(deleteRes.status).toBe(200);
    expect(
      (await getJson<SettingsDto>("/settings")).activeProviderId
    ).toBeNull();
    expect(first.id).toBeTruthy();

    const deleteMissing = await SELF.fetch(`${API}/providers/tidak-ada`, {
      method: "DELETE",
    });
    expect(deleteMissing.status).toBe(404);

    const activateMissing = await postJson("/providers/tidak-ada/activate", {});
    expect(activateMissing.status).toBe(404);
  });

  it("menyimpan budget, timezone, tavily key tanpa membocorkan plaintext", async () => {
    const res = await putJson("/settings", {
      budgetCapUsd: 7.5,
      timezone: "Asia/Makassar",
      tavilyKey: "tvly-rahasia-panjang-2468",
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain("tvly-rahasia");
    expect(text).not.toContain("v1.");
    const settings = JSON.parse(text) as SettingsDto;
    expect(settings.budgetCapUsd).toBe(7.5);
    expect(settings.timezone).toBe("Asia/Makassar");
    expect(settings.tavilyKeySet).toBe(true);
    expect(settings.tavilyKeyMasked).toBe("••••2468");

    const row = await env.DB.prepare(
      "SELECT value FROM settings WHERE key = 'tavily_key_enc'"
    ).first<{ value: string }>();
    expect(row?.value.startsWith("v1.")).toBe(true);
    await expect(decryptSecret(row?.value ?? "", env.APP_SECRET)).resolves.toBe(
      "tvly-rahasia-panjang-2468"
    );

    const badTz = await putJson("/settings", { timezone: "Mars/Olympus" });
    expect(badTz.status).toBe(400);
    expect(
      ((await badTz.json()) as { error: { code: string } }).error.code
    ).toBe("invalid_timezone");

    const badBudget = await putJson("/settings", { budgetCapUsd: -1 });
    expect(badBudget.status).toBe(400);

    const badActive = await putJson("/settings", {
      activeProviderId: "tidak-ada",
    });
    expect(badActive.status).toBe(400);

    const clearActive = await putJson("/settings", { activeProviderId: null });
    expect(clearActive.status).toBe(200);
    expect(
      ((await clearActive.json()) as SettingsDto).activeProviderId
    ).toBeNull();

    const keepTavily = await putJson("/settings", { budgetCapUsd: 5 });
    expect(keepTavily.status).toBe(200);
    const kept = (await keepTavily.json()) as SettingsDto;
    expect(kept.tavilyKeySet).toBe(true);
    expect(kept.tavilyKeyMasked).toBe("••••2468");
  });
});
