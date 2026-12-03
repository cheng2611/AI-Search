import { createHash } from "node:crypto";
import { load } from "cheerio";
import { cacheGet, cacheSet } from "./cache";
import { getEnv } from "./env";
import type { FusedResult } from "./search/types";

/**
 * 结果页正文摘录（B 方案）。
 *
 * 仅对 Top N 结果并行抓取 HTML，提取正文前若干字符作为 `sources[].summary`；
 * 失败/超时/非 HTML 时回退为搜索引擎给的 snippet，不影响搜索结果本身。
 */

const MAX_HTML_BYTES = 1_500_000;
const SUMMARY_CACHE_TTL_SECONDS = 600;
const USER_AGENT = "AI-Search/1.0 (summary preview; +https://github.com/ai-search)";

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".home", ".lan"];
const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal", "169.254.169.254", "::1"]);

function isPrivateIpv4(host: string): boolean {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const octets = match.slice(1).map((part) => Number.parseInt(part, 10));
  if (octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) return true;
  const [a, b] = octets;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

/** 拒绝 localhost / 私网 / 元数据地址，避免把结果页抓取变成 SSRF */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname
    .toLowerCase()
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .replace(/\.$/, "");

  if (!host) return true;
  if (BLOCKED_HOSTS.has(host)) return true;
  if (BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;

  if (host.startsWith("::ffff:")) {
    return isPrivateIpv4(host.slice("::ffff:".length));
  }

  if (isPrivateIpv4(host)) return true;

  // IPv6 私网/链路本地
  if (host.includes(":")) {
    const normalized = host.toLowerCase();
    if (
      normalized === "::" ||
      normalized === "::1" ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("fe8") ||
      normalized.startsWith("fe9") ||
      normalized.startsWith("fea") ||
      normalized.startsWith("feb")
    ) {
      return true;
    }
  }

  return false;
}

function cleanText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** 截断到 maxChars，尽量在句末/空格处断开并加省略号 */
export function truncateSummary(text: string, maxChars: number): string {
  const normalized = cleanText(text);
  if (!normalized) return "";
  if (normalized.length <= maxChars) return normalized;

  const budget = Math.max(1, maxChars - 1);
  const slice = normalized.slice(0, budget);
  const boundary = Math.max(
    slice.lastIndexOf("。"),
    slice.lastIndexOf("."),
    slice.lastIndexOf("！"),
    slice.lastIndexOf("？"),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? "),
    slice.lastIndexOf("；"),
    slice.lastIndexOf("; "),
    slice.lastIndexOf(" "),
  );
  const base = boundary > budget * 0.6 ? slice.slice(0, boundary) : slice;
  return `${base.trimEnd()}…`;
}

/** 从 HTML 提取正文文本并截断；独立导出便于单测 */
export function extractSummaryFromHtml(html: string, maxChars: number): string {
  if (!html) return "";

  const $ = load(html);
  $("script,style,noscript,svg,iframe,form,nav,footer,header,aside,button,menu,template").remove();

  const paragraphs = $("p")
    .map((_, element) => cleanText($(element).text()))
    .get()
    .filter((text) => text.length >= 30)
    .join(" ");

  const selectors = [
    "article",
    "main",
    "[role='main']",
    ".post-content",
    ".article-content",
    ".entry-content",
    ".article-body",
    ".content",
    "body",
  ];

  let containerText = "";
  for (const selector of selectors) {
    const text = cleanText($(selector).first().text());
    if (text.length > containerText.length) containerText = text;
  }

  const text = paragraphs.length >= 200 ? paragraphs : containerText;
  return truncateSummary(text, maxChars);
}

async function fetchPageSummary(
  rawUrl: string,
  maxChars: number,
  timeoutMs: number,
  signal: AbortSignal | undefined,
  redirects = 0,
): Promise<string | null> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (isPrivateHost(url.hostname)) return null;

  const cacheKey = `summary:${createHash("sha256").update(url.toString()).digest("hex")}`;
  const cached = cacheGet<string>(cacheKey);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener("abort", onExternalAbort, { once: true });

  try {
    const response = await fetch(url.toString(), {
      method: "GET",
      redirect: "manual",
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml,text/plain;q=0.8",
        "accept-language": "zh-CN,zh;q=0.9,en;q=0.8",
      },
      signal: controller.signal,
      cache: "no-store",
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location || redirects >= 1) return null;
      const next = new URL(location, url);
      // 只跟随同主机一次，避免开放重定向被用于 SSRF
      if (next.hostname !== url.hostname) return null;
      return fetchPageSummary(next.toString(), maxChars, timeoutMs, signal, redirects + 1);
    }

    if (!response.ok) return null;

    const contentType = response.headers.get("content-type") ?? "";
    if (!/text\/html|text\/plain/i.test(contentType)) return null;

    const declaredLength = Number.parseInt(response.headers.get("content-length") ?? "", 10);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_HTML_BYTES) return null;

    const body = await response.text();
    if (body.length > MAX_HTML_BYTES) return null;

    const summary = extractSummaryFromHtml(body, maxChars);
    if (!summary) return null;

    cacheSet(cacheKey, summary, SUMMARY_CACHE_TTL_SECONDS);
    return summary;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onExternalAbort);
  }
}

/**
 * 为 Top N 结果补充 summary；已有足够长 snippet 的结果直接复用，避免多余请求。
 * 任何失败都静默回退，不影响搜索结果。
 */
export async function enrichWithSummaries(
  results: FusedResult[],
  signal?: AbortSignal,
): Promise<FusedResult[]> {
  const env = getEnv();
  const topN = Math.min(results.length, env.summaryTopN);
  if (topN <= 0) return results;

  const summaries = await Promise.all(
    results.slice(0, topN).map(async (result) => {
      if (result.snippet.length >= env.summaryMaxChars) return result.snippet;
      return fetchPageSummary(result.url, env.summaryMaxChars, env.summaryTimeoutMs, signal);
    }),
  );

  return results.map((result, index) => {
    const summary = index < topN ? summaries[index] : null;
    return summary ? { ...result, summary } : result;
  });
}
