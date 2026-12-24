import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encryptSecret } from "../src/worker/lib/crypto";
import { isPublicHttpUrl } from "../src/worker/lib/url-guard";
import {
  extractTextFromHtml,
  researchTopic,
} from "../src/worker/services/research";
import { resetDatabase } from "./reset-db";

beforeEach(resetDatabase);

afterEach(() => {
  vi.restoreAllMocks();
});

async function configureTavily(key = "tvly-test-key-1234"): Promise<void> {
  const encrypted = await encryptSecret(key, env.APP_SECRET);
  await env.DB.prepare(
    "INSERT INTO settings (key, value, updated_at) VALUES ('tavily_key_enc', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  )
    .bind(encrypted, new Date().toISOString())
    .run();
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function resolveUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

describe("SSRF guard URL", () => {
  it("menolak host lokal, IP privat, dan skema selain http/https", () => {
    const blocked = [
      "http://localhost/",
      "http://app.localhost/",
      "http://intranet/",
      "http://service.internal/",
      "http://printer.local/",
      "http://127.0.0.1/",
      "http://127.0.0.2:8080/",
      "http://10.0.0.5/",
      "http://172.16.0.1/",
      "http://172.31.255.254/",
      "http://192.168.1.1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://100.64.0.1/",
      "http://0.0.0.0/",
      "http://2130706433/",
      "http://[::1]/",
      "http://[fc00::1]/",
      "http://[fd12:3456::1]/",
      "http://[fe80::1]/",
      "http://[::ffff:127.0.0.1]/",
      "ftp://contoh.com/file",
      "file:///etc/passwd",
      "https://user:pass@contoh.com/",
    ];
    for (const url of blocked) {
      expect(isPublicHttpUrl(url), url).toBe(false);
    }
  });

  it("menerima URL publik http/https", () => {
    const allowed = [
      "https://developer.mozilla.org/en-US/docs/Web/JavaScript",
      "https://github.com/microsoft/TypeScript",
      "https://docs.python.org/3/tutorial/",
      "https://93.184.216.34/",
      "https://[2606:2800:220:1:248:1893:25c8:1946]/",
    ];
    for (const url of allowed) {
      expect(isPublicHttpUrl(url), url).toBe(true);
    }
  });
});

describe("ekstraksi teks halaman", () => {
  it("membuang script/style/komentar, mendekode entity, dan merapikan spasi", () => {
    const html = [
      "<html><head><title>T</title><style>.x{color:red}</style>",
      "<script>alert('jahat')</script></head><body>",
      "<h1>Generics &amp; Constraints</h1><!-- komentar -->",
      "<p>  Type   parameter\n  &lt;T&gt; &#39;aman&#39; &nbsp; </p>",
      "<noscript>no js</noscript></body></html>",
    ].join("");
    const text = extractTextFromHtml(html);
    expect(text).toBe("T Generics & Constraints Type parameter <T> 'aman'");
    expect(text).not.toContain("alert");
    expect(text).not.toContain("color:red");
  });
});

describe("researchTopic (Tavily opsional)", () => {
  it("tanpa Tavily key mengembalikan available:false tanpa fetch", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const result = await researchTopic(env.DB, env.APP_SECRET, {
      queries: ["typescript generics"],
    });
    expect(result).toEqual({
      available: false,
      queries: ["typescript generics"],
      reason: "not_configured",
      sources: [],
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it("mencari lewat Tavily (max 3 search), mengambil halaman, fallback saat fetch gagal, dan memblokir redirect privat", async () => {
    await configureTavily();
    const searchResults = [
      {
        title: "MDN Generics",
        url: "https://developer.mozilla.org/docs/Generics",
        content: "MDN snippet",
        score: 0.9,
      },
      {
        title: "GitHub TS",
        url: "https://github.com/microsoft/TypeScript",
        content: "GitHub fallback content",
        score: 0.8,
      },
      {
        title: "Contoh Docs",
        url: "https://docs.example.com/start",
        content: "Docs snippet",
        score: 0.7,
      },
    ];
    const calls: Array<{
      body: Record<string, unknown>;
      headers: Headers;
      url: string;
    }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = resolveUrl(input);
      calls.push({
        url,
        headers: new Headers(init?.headers),
        body:
          typeof init?.body === "string"
            ? (JSON.parse(init.body) as Record<string, unknown>)
            : {},
      });
      if (url === "https://api.tavily.com/search") {
        return Promise.resolve(jsonResponse({ results: searchResults }));
      }
      if (url === "https://developer.mozilla.org/docs/Generics") {
        return Promise.resolve(
          htmlResponse(
            "<html><body><script>evil()</script><h1>Generics</h1><p>Type parameter &amp; constraint</p></body></html>"
          )
        );
      }
      if (url === "https://github.com/microsoft/TypeScript") {
        return Promise.resolve(htmlResponse("error", 500));
      }
      if (url === "https://docs.example.com/start") {
        return Promise.resolve(
          Response.redirect("http://169.254.169.254/latest/meta-data/", 302)
        );
      }
      throw new Error(`fetch tak terduga: ${url}`);
    });

    const result = await researchTopic(env.DB, env.APP_SECRET, {
      queries: [
        "  TypeScript Generics ",
        "typescript generics",
        "b",
        "c",
        "d",
        "e",
      ],
    });

    expect(result.available).toBe(true);
    expect(result.queries).toHaveLength(3); // default maxSearches = 3, dedupe case-insensitive
    expect(result.sources).toHaveLength(3);

    const tavilyCalls = calls.filter((call) => call.url.endsWith("/search"));
    expect(tavilyCalls).toHaveLength(3);
    const [firstTavily] = tavilyCalls;
    expect(firstTavily.headers.get("authorization")).toBe(
      "Bearer tvly-test-key-1234"
    );
    expect(firstTavily.body).toMatchObject({
      query: "TypeScript Generics",
      max_results: 4,
      search_depth: "basic",
    });

    const [mdn, github, docs] = result.sources;
    expect(mdn).toMatchObject({
      url: "https://developer.mozilla.org/docs/Generics",
      title: "MDN Generics",
      publisher: "developer.mozilla.org",
    });
    expect(mdn.fetchedAt).not.toBeNull();
    expect(mdn.quote).toContain("Generics Type parameter & constraint");
    expect(mdn.quote).not.toContain("evil");

    expect(github.fetchedAt).toBeNull();
    expect(github.quote).toBe("GitHub fallback content");

    expect(docs.fetchedAt).toBeNull();
    expect(docs.quote).toBe("Docs snippet");

    const pageUrls = calls.map((call) => call.url);
    expect(pageUrls.some((url) => url.includes("169.254.169.254"))).toBe(false);
    expect(pageUrls.some((url) => url.includes("127.0.0.1"))).toBe(false);
  });

  it("melewati URL hasil pencarian yang privat tanpa mengambil halaman", async () => {
    await configureTavily();
    const urls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = resolveUrl(input);
      urls.push(url);
      return Promise.resolve(
        jsonResponse({
          results: [
            {
              title: "Internal",
              url: "http://127.0.0.1/admin",
              content: "rahasia",
              score: 0.99,
            },
            {
              title: "Metadata",
              url: "http://169.254.169.254/latest/meta-data/",
              content: "rahasia",
              score: 0.98,
            },
          ],
        })
      );
    });

    const result = await researchTopic(env.DB, env.APP_SECRET, {
      queries: ["rahasia"],
    });
    expect(result.available).toBe(true);
    expect(result.sources).toEqual([]);
    expect(urls).toEqual(["https://api.tavily.com/search"]);
  });

  it("semua pencarian Tavily gagal → available:false reason error", async () => {
    await configureTavily();
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(jsonResponse({ error: "down" }, 500))
    );
    const result = await researchTopic(env.DB, env.APP_SECRET, {
      queries: ["a", "b"],
    });
    expect(result).toEqual({
      available: false,
      queries: ["a", "b"],
      reason: "error",
      sources: [],
    });
  });

  it("mencari video lewat Tavily dan memverifikasi link YouTube via oEmbed", async () => {
    await configureTavily();
    const articleUrl = "https://developer.mozilla.org/docs/Generics";
    const videoUrl = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(videoUrl)}&format=json`;
    const seenBodies: Record<string, unknown>[] = [];
    const seenUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = resolveUrl(input);
      seenUrls.push(url);
      if (url === "https://api.tavily.com/search") {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        seenBodies.push(body);
        if (String(body.query).toLowerCase().includes("youtube")) {
          return Promise.resolve(
            jsonResponse({
              results: [
                {
                  title: "Bukan YouTube",
                  url: "https://youtube.com.evil.example/watch?v=palsu",
                  content: "abaikan",
                  score: 0.99,
                },
                {
                  title: "Video Generics",
                  url: videoUrl,
                  content: "Snippet video generics",
                  score: 0.8,
                },
              ],
            })
          );
        }
        return Promise.resolve(
          jsonResponse({
            results: [
              {
                title: "MDN Generics",
                url: articleUrl,
                content: "MDN snippet",
                score: 0.9,
              },
            ],
          })
        );
      }
      if (url === articleUrl) {
        return Promise.resolve(
          htmlResponse("<html><body><p>Artikel generics.</p></body></html>")
        );
      }
      if (url === oembedUrl) {
        return Promise.resolve(
          jsonResponse({
            title: "Video Generics",
            author_name: "Channel TS",
          })
        );
      }
      throw new Error(`fetch tak terduga: ${url}`);
    });

    const result = await researchTopic(env.DB, env.APP_SECRET, {
      queries: ["TypeScript Generics tutorial"],
      maxSearches: 1,
      maxPages: 3,
      videoQuery: "TypeScript Generics youtube tutorial",
    });

    expect(result.available).toBe(true);
    expect(result.sources).toHaveLength(2);
    expect(result.sources[0]).toMatchObject({
      url: articleUrl,
      kind: "article",
    });
    expect(result.sources[1]).toMatchObject({
      url: videoUrl,
      kind: "video",
      title: "Video Generics",
      publisher: "Channel TS",
      quote: "Snippet video generics",
    });
    expect(seenBodies).toHaveLength(2);
    expect(seenUrls.some((url) => url === videoUrl)).toBe(false);
    expect(seenUrls.filter((url) => url === oembedUrl)).toHaveLength(1);
  });

  it("melewati video YouTube yang gagal diverifikasi oEmbed tanpa menggagalkan riset artikel", async () => {
    await configureTavily();
    const articleUrl = "https://developer.mozilla.org/docs/Generics";
    const videoUrl = "https://youtu.be/dQw4w9WgXcQ";
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = resolveUrl(input);
      if (url === "https://api.tavily.com/search") {
        return Promise.resolve(
          jsonResponse({
            results: [
              {
                title: "MDN Generics",
                url: articleUrl,
                content: "MDN snippet",
                score: 0.9,
              },
              {
                title: "Video Gagal",
                url: videoUrl,
                content: "Snippet video",
                score: 0.7,
              },
            ],
          })
        );
      }
      if (url === articleUrl) {
        return Promise.resolve(
          htmlResponse("<html><body><p>Artikel generics.</p></body></html>")
        );
      }
      if (url.startsWith("https://www.youtube.com/oembed")) {
        return Promise.resolve(jsonResponse({ error: "not found" }, 404));
      }
      throw new Error(`fetch tak terduga: ${url}`);
    });

    const result = await researchTopic(env.DB, env.APP_SECRET, {
      queries: ["TypeScript Generics tutorial"],
      maxSearches: 1,
      maxPages: 3,
      videoQuery: "TypeScript Generics youtube tutorial",
    });

    expect(result.available).toBe(true);
    expect(result.sources.map((source) => source.url)).toEqual([articleUrl]);
    expect(result.sources[0]?.kind).toBe("article");
  });

  it("sebagian pencarian gagal tetap memakai hasil yang berhasil", async () => {
    await configureTavily();
    let searchCall = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url === "https://api.tavily.com/search") {
        searchCall += 1;
        if (searchCall === 1) {
          return Promise.resolve(jsonResponse({ error: "down" }, 500));
        }
        return Promise.resolve(
          jsonResponse({
            results: [
              {
                title: "Docs",
                url: "https://docs.example.org/guide",
                content: "Isi panduan dari Tavily",
                score: 0.8,
              },
            ],
          })
        );
      }
      return Promise.resolve(htmlResponse("<p>Halaman panduan</p>"));
    });

    const result = await researchTopic(env.DB, env.APP_SECRET, {
      queries: ["a", "b"],
    });
    expect(result.available).toBe(true);
    expect(result.sources).toHaveLength(1);
    expect(result.sources[0]).toMatchObject({
      url: "https://docs.example.org/guide",
      publisher: "docs.example.org",
      quote: "Halaman panduan",
    });
    expect(result.sources[0].fetchedAt).not.toBeNull();
  });
});
