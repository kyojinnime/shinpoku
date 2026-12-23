import { SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase } from "./reset-db";

const API = "http://example.com/api";

beforeEach(resetDatabase);

describe("header keamanan & CORS same-origin", () => {
  it("semua route API memuat header keamanan dengan CSP ketat tanpa unsafe-eval", async () => {
    const res = await SELF.fetch(`${API}/health`);
    expect(res.status).toBe(200);
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("font-src 'self'");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toContain("unsafe-inline' 'self'");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("referrer-policy")).toBe(
      "strict-origin-when-cross-origin"
    );
    expect(res.headers.get("permissions-policy")).toContain("camera=()");
    expect(res.headers.get("cross-origin-opener-policy")).toBe("same-origin");
  });

  it("menolak Origin lintas origin (403) dan mengizinkan same-origin tanpa header CORS terbuka", async () => {
    const cross = await SELF.fetch(`${API}/health`, {
      headers: { Origin: "https://evil.example" },
    });
    expect(cross.status).toBe(403);
    expect(
      ((await cross.json()) as { error: { code: string } }).error.code
    ).toBe("forbidden_origin");
    expect(cross.headers.get("content-security-policy")).toContain(
      "default-src 'self'"
    );

    const same = await SELF.fetch(`${API}/health`, {
      headers: { Origin: "http://example.com" },
    });
    expect(same.status).toBe(200);
    expect(same.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("rate limit /api/chat mengembalikan 429 setelah 30 pesan per menit", async () => {
    const headers = {
      "Content-Type": "application/json",
      "CF-Connecting-IP": "203.0.113.55",
    };
    for (let index = 0; index < 30; index += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: pengujian batas rate limit harus berurutan agar hitungan pasti
      const res = await SELF.fetch(`${API}/chat`, {
        method: "POST",
        headers,
        body: JSON.stringify({ message: "" }),
      });
      expect(res.status).toBe(400);
    }
    const blocked = await SELF.fetch(`${API}/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({ message: "" }),
    });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    expect(
      ((await blocked.json()) as { error: { code: string } }).error.code
    ).toBe("rate_limited");
  });
});
