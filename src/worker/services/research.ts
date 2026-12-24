import type { ResearchResult, ResearchSource } from "../../shared/research";
import { USER_AGENT } from "../adapters/types";
import { firstRow, nowIso } from "../db";
import { decryptSecret } from "../lib/crypto";
import { UrlGuardError, validatePublicUrl } from "../lib/url-guard";

const TAVILY_SEARCH_URL = "https://api.tavily.com/search";
const YOUTUBE_OEMBED_URL = "https://www.youtube.com/oembed";
const MAX_QUERIES = 5;
const MAX_QUERY_LENGTH = 240;
const DEFAULT_MAX_SEARCHES = 3;
const DEFAULT_MAX_PAGES = 3;
const TAVILY_MAX_RESULTS = 4;
const TAVILY_TIMEOUT_MS = 15_000;
const PAGE_TIMEOUT_MS = 10_000;
const OEMBED_TIMEOUT_MS = 10_000;
const MAX_PAGE_BYTES = 300_000;
const MAX_EXCERPT_CHARS = 1200;
const MAX_VIDEO_QUOTE_CHARS = 300;
const MAX_REDIRECTS = 3;
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "www.youtu.be",
]);
const YOUTUBE_ID = /^[A-Za-z0-9_-]{6,20}$/u;

const SCRIPT_STYLE_BLOCKS =
  /<(?<tag>script|style|noscript|svg|template)\b[\s\S]*?<\/\k<tag>>/giu;
const HTML_COMMENTS = /<!--[\s\S]*?-->/gu;
const HTML_TAGS = /<[^>]+>/gu;
const WHITESPACE = /\s+/gu;
const LEADING_WWW = /^www\./u;
const HTML_ENTITIES: [RegExp, string][] = [
  [/&nbsp;/giu, " "],
  [/&amp;/giu, "&"],
  [/&lt;/giu, "<"],
  [/&gt;/giu, ">"],
  [/&quot;/giu, '"'],
  [/&#39;|&apos;/giu, "'"],
];
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface ResearchOptions {
  maxPages?: number;
  maxSearches?: number;
  queries: string[];
  videoQuery?: string;
}

interface TavilyResult {
  content: string;
  score: number;
  title: string;
  url: string;
}

interface PageResult {
  finalUrl: string;
  text: string;
}

function normalizeQueries(queries: string[], maxSearches: number): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const raw of queries) {
    const query = raw
      .trim()
      .replace(WHITESPACE, " ")
      .slice(0, MAX_QUERY_LENGTH);
    const key = query.toLowerCase();
    if (!query || seen.has(key)) {
      continue;
    }
    seen.add(key);
    normalized.push(query);
  }
  return normalized.slice(0, Math.min(maxSearches, MAX_QUERIES));
}

async function getTavilyKey(
  db: D1Database,
  appSecret: string
): Promise<string | null> {
  const row = await firstRow<{ value: string }>(
    db,
    "SELECT value FROM settings WHERE key = 'tavily_key_enc'"
  );
  if (!row?.value) {
    return null;
  }
  try {
    const key = await decryptSecret(row.value, appSecret);
    return key.trim() || null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function searchTavily(
  apiKey: string,
  query: string
): Promise<TavilyResult[]> {
  const response = await fetch(TAVILY_SEARCH_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "User-Agent": USER_AGENT,
    },
    body: JSON.stringify({
      query,
      max_results: TAVILY_MAX_RESULTS,
      search_depth: "basic",
    }),
    signal: AbortSignal.timeout(TAVILY_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Tavily HTTP ${response.status}`);
  }
  const payload: unknown = await response.json();
  if (!(isRecord(payload) && Array.isArray(payload.results))) {
    return [];
  }
  const results: TavilyResult[] = [];
  for (const item of payload.results) {
    if (!isRecord(item)) {
      continue;
    }
    const { title, url, content, score } = item;
    if (typeof url !== "string" || typeof content !== "string") {
      continue;
    }
    results.push({
      title: typeof title === "string" ? title : "",
      url,
      content,
      score: typeof score === "number" ? score : 0,
    });
  }
  return results;
}

async function readLimitedText(
  response: Response,
  maxBytes: number
): Promise<string> {
  if (!response.body) {
    return "";
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      // biome-ignore lint/performance/noAwaitInLoops: membaca body stream berurutan per chunk
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value) {
        const remaining = maxBytes - total;
        const slice =
          value.length > remaining ? value.slice(0, remaining) : value;
        chunks.push(slice);
        total += slice.length;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(merged);
}

export function extractTextFromHtml(html: string): string {
  let text = html
    .replace(SCRIPT_STYLE_BLOCKS, " ")
    .replace(HTML_COMMENTS, " ")
    .replace(HTML_TAGS, " ");
  for (const [entity, replacement] of HTML_ENTITIES) {
    text = text.replace(entity, replacement);
  }
  return text.replace(WHITESPACE, " ").trim();
}

function isHtmlLike(contentType: string): boolean {
  const type = contentType.toLowerCase();
  return type.includes("text/html") || type.includes("text/plain");
}

/** Ambil halaman publik dengan guard SSRF, batas redirect, timeout, dan batas ukuran. */
export async function fetchPublicPage(rawUrl: string): Promise<PageResult> {
  let current = validatePublicUrl(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: redirect harus diikuti berurutan
    const response = await fetch(current.toString(), {
      method: "GET",
      redirect: "manual",
      headers: {
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
        "User-Agent": USER_AGENT,
      },
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
    });
    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get("location");
      if (!location) {
        throw new UrlGuardError("Redirect tanpa Location");
      }
      current = validatePublicUrl(new URL(location, current).toString());
      continue;
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    if (!isHtmlLike(response.headers.get("content-type") ?? "")) {
      throw new Error("Bukan halaman HTML/teks");
    }
    const body = await readLimitedText(response, MAX_PAGE_BYTES);
    return { finalUrl: current.toString(), text: extractTextFromHtml(body) };
  }
  throw new UrlGuardError("Terlalu banyak redirect");
}

function publisherFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(LEADING_WWW, "");
  } catch {
    return "";
  }
}

async function toSource(
  candidate: TavilyResult
): Promise<ResearchSource | null> {
  try {
    validatePublicUrl(candidate.url);
  } catch {
    return null;
  }
  if (isYouTubeUrl(candidate.url)) {
    return null;
  }
  const publisher = publisherFromUrl(candidate.url);
  const title = candidate.title.trim() || publisher || candidate.url;
  try {
    const page = await fetchPublicPage(candidate.url);
    const quote =
      page.text.slice(0, MAX_EXCERPT_CHARS) ||
      candidate.content.slice(0, MAX_EXCERPT_CHARS);
    return {
      url: candidate.url,
      title,
      publisher,
      fetchedAt: nowIso(),
      quote,
      kind: "article",
    };
  } catch {
    return {
      url: candidate.url,
      title,
      publisher,
      fetchedAt: null,
      quote: candidate.content.slice(0, MAX_EXCERPT_CHARS).trim(),
      kind: "article",
    };
  }
}

/** Query riset per Concept: judul + objective, plus pencarian video opsional. */
export function conceptResearchQueries(concept: {
  objective: string;
  title: string;
}): { queries: string[]; videoQuery: string } {
  const base = [concept.title, concept.objective]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
  const articleQuery = (base || concept.title)
    .replace(WHITESPACE, " ")
    .slice(0, MAX_QUERY_LENGTH);
  const videoQuery = `${concept.title} youtube tutorial`
    .replace(WHITESPACE, " ")
    .slice(0, MAX_QUERY_LENGTH);
  return { queries: [articleQuery], videoQuery };
}

export function isYouTubeUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      YOUTUBE_HOSTS.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

function canonicalYouTubeUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (!YOUTUBE_HOSTS.has(parsed.hostname.toLowerCase())) {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    const segments = parsed.pathname.split("/").filter(Boolean);
    let id = "";
    if (host === "youtu.be" || host === "www.youtu.be") {
      id = segments[0] ?? "";
    } else if (parsed.pathname === "/watch") {
      id = parsed.searchParams.get("v") ?? "";
    } else if (["shorts", "embed", "live"].includes(segments[0] ?? "")) {
      id = segments[1] ?? "";
    }
    if (!YOUTUBE_ID.test(id)) {
      return null;
    }
    return `https://www.youtube.com/watch?v=${id}`;
  } catch {
    return null;
  }
}

async function verifyYouTubeVideo(
  candidate: TavilyResult
): Promise<ResearchSource | null> {
  const videoUrl = canonicalYouTubeUrl(candidate.url);
  if (!videoUrl) {
    return null;
  }
  try {
    const oembedUrl = `${YOUTUBE_OEMBED_URL}?url=${encodeURIComponent(videoUrl)}&format=json`;
    const response = await fetch(oembedUrl, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      },
      signal: AbortSignal.timeout(OEMBED_TIMEOUT_MS),
    });
    if (!response.ok) {
      return null;
    }
    const payload: unknown = await response.json();
    if (!isRecord(payload)) {
      return null;
    }
    const title = typeof payload.title === "string" ? payload.title.trim() : "";
    const channel =
      typeof payload.author_name === "string" ? payload.author_name.trim() : "";
    if (!(title && channel)) {
      return null;
    }
    const quote =
      candidate.content.trim().slice(0, MAX_VIDEO_QUOTE_CHARS) ||
      `Video YouTube oleh ${channel}`;
    return {
      url: videoUrl,
      title: title.slice(0, 300),
      publisher: channel.slice(0, 160),
      fetchedAt: nowIso(),
      quote,
      kind: "video",
    };
  } catch {
    return null;
  }
}

function rankedArticleCandidates(
  results: TavilyResult[],
  maxPages: number
): TavilyResult[] {
  const byUrl = new Map<string, TavilyResult>();
  for (const result of results) {
    if (isYouTubeUrl(result.url)) {
      continue;
    }
    const existing = byUrl.get(result.url);
    if (!existing || result.score > existing.score) {
      byUrl.set(result.url, result);
    }
  }
  return [...byUrl.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, maxPages);
}

function rankedVideoCandidates(
  videoOutcome: TavilyResult[] | null,
  articleResults: TavilyResult[]
): TavilyResult[] {
  const byCanonical = new Map<string, TavilyResult>();
  const candidates = [
    ...(videoOutcome ?? []),
    ...articleResults.filter((result) => isYouTubeUrl(result.url)),
  ];
  for (const candidate of candidates) {
    const canonical = canonicalYouTubeUrl(candidate.url);
    if (!canonical) {
      continue;
    }
    const existing = byCanonical.get(canonical);
    if (!existing || candidate.score > existing.score) {
      byCanonical.set(canonical, candidate);
    }
  }
  return [...byCanonical.values()].sort((a, b) => b.score - a.score);
}

async function findVerifiedVideo(
  candidates: TavilyResult[]
): Promise<ResearchSource | null> {
  for (const candidate of candidates) {
    // biome-ignore lint/performance/noAwaitInLoops: verifikasi oEmbed dicoba berurutan sampai ada video yang valid
    const verified = await verifyYouTubeVideo(candidate);
    if (verified) {
      return verified;
    }
  }
  return null;
}

/**
 * Satu pintu riset: Tavily search (Basic) + fetch 2–3 halaman.
 * Tanpa Tavily key → { available: false, reason: "not_configured" } tanpa fetch.
 */
export async function researchTopic(
  db: D1Database,
  appSecret: string,
  options: ResearchOptions
): Promise<ResearchResult> {
  const maxSearches = Math.max(
    1,
    Math.min(options.maxSearches ?? DEFAULT_MAX_SEARCHES, MAX_QUERIES)
  );
  const queries = normalizeQueries(options.queries, maxSearches);
  if (queries.length === 0) {
    return { available: false, queries: [], reason: "no_results", sources: [] };
  }

  const apiKey = await getTavilyKey(db, appSecret);
  if (!apiKey) {
    return {
      available: false,
      queries,
      reason: "not_configured",
      sources: [],
    };
  }

  const videoQuery = options.videoQuery
    ? (normalizeQueries([options.videoQuery], 1)[0] ?? null)
    : null;
  const articleOutcomes = await Promise.all(
    queries.map(async (query) => {
      try {
        return await searchTavily(apiKey, query);
      } catch {
        return null;
      }
    })
  );
  const videoOutcome = videoQuery
    ? await searchTavily(apiKey, videoQuery).catch(() => null)
    : null;
  const succeeded = articleOutcomes.filter(
    (outcome): outcome is TavilyResult[] => outcome !== null
  );
  if (succeeded.length === 0 && videoOutcome === null) {
    return { available: false, queries, reason: "error", sources: [] };
  }

  const allArticleResults = succeeded.flat();
  const maxPages = Math.max(
    1,
    Math.min(options.maxPages ?? DEFAULT_MAX_PAGES, DEFAULT_MAX_PAGES)
  );
  const articleSources = (
    await Promise.all(
      rankedArticleCandidates(allArticleResults, maxPages).map((candidate) =>
        toSource(candidate)
      )
    )
  ).filter((source): source is ResearchSource => source !== null);
  const videoSource = await findVerifiedVideo(
    rankedVideoCandidates(videoOutcome, allArticleResults)
  );

  return {
    available: true,
    queries,
    sources: videoSource ? [...articleSources, videoSource] : articleSources,
  };
}
