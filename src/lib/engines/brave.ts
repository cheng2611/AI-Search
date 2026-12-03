import { load } from "cheerio";
import { EngineError, type Engine, type EngineResult } from "./types";
import { fetchText } from "./http";
import { cleanText, toAbsoluteUrl } from "./parse";
import { getEnv } from "../env";

interface BraveApiResponse {
  web?: {
    results?: {
      title?: string;
      url?: string;
      description?: string;
      age?: string;
      page_age?: string;
    }[];
  };
}

function braveSafeSearch(value: number): string {
  if (value >= 2) return "strict";
  if (value >= 1) return "moderate";
  return "off";
}

async function searchViaApi(ctx: Parameters<Engine["search"]>[0], apiKey: string): Promise<EngineResult[]> {
  const url = new URL("https://api.search.brave.com/res/v1/web/search");
  url.searchParams.set("q", ctx.query);
  url.searchParams.set("count", String(Math.min(20, Math.max(1, ctx.limit))));
  url.searchParams.set("safesearch", braveSafeSearch(ctx.safeSearch));
  const language = ctx.lang.split("-")[0];
  if (language) url.searchParams.set("search_lang", language);
  if (ctx.page > 1) url.searchParams.set("offset", String((ctx.page - 1) * 10));
  if (ctx.timeRange === "day") url.searchParams.set("freshness", "pd");
  else if (ctx.timeRange === "week") url.searchParams.set("freshness", "pw");
  else if (ctx.timeRange === "month") url.searchParams.set("freshness", "pm");
  else if (ctx.timeRange === "year") url.searchParams.set("freshness", "py");

  const response = await fetchText(url.toString(), {
    timeoutMs: ctx.timeoutMs,
    signal: ctx.signal,
    headers: {
      accept: "application/json",
      "x-subscription-token": apiKey,
    },
  });

  let payload: BraveApiResponse;
  try {
    payload = JSON.parse(response.body) as BraveApiResponse;
  } catch {
    throw new EngineError("parse", "Brave API 返回了非 JSON 响应");
  }

  return (payload.web?.results ?? [])
    .map((item): EngineResult | null => {
      const target = toAbsoluteUrl(item.url, "https://search.brave.com");
      if (!target || !item.title) return null;
      return {
        title: cleanText(item.title),
        url: target,
        snippet: cleanText(item.description ?? ""),
        publishedAt: item.page_age ?? item.age,
      } satisfies EngineResult;
    })
    .filter((item): item is EngineResult => item !== null)
    .slice(0, ctx.limit);
}

async function searchViaHtml(ctx: Parameters<Engine["search"]>[0]): Promise<EngineResult[]> {
  const url = new URL("https://search.brave.com/search");
  url.searchParams.set("q", ctx.query);
  url.searchParams.set("source", "web");
  if (ctx.safeSearch >= 1) url.searchParams.set("safesearch", braveSafeSearch(ctx.safeSearch));

  const response = await fetchText(url.toString(), {
    timeoutMs: ctx.timeoutMs,
    signal: ctx.signal,
    headers: { accept: "text/html,application/xhtml+xml" },
  });

  if (/captcha|verify you are human|access denied/i.test(response.body) && !/snippet/.test(response.body)) {
    throw new EngineError(
      "blocked",
      "Brave 网页端触发了人机验证；建议配置 BRAVE_API_KEY 使用官方 API",
    );
  }

  const $ = load(response.body);
  const results: EngineResult[] = [];
  const seen = new Set<string>();

  $("div.snippet[data-type='web'], div.snippet[data-type=\"web\"]").each((_, element) => {
    if (results.length >= ctx.limit) return;
    const node = $(element);
    const anchor = node.find("a[href]").first();
    const target = toAbsoluteUrl(anchor.attr("href"), "https://search.brave.com");
    if (!target || seen.has(target)) return;

    const title = cleanText(node.find(".title").first().text() || anchor.text());
    if (!title) return;

    const snippet = cleanText(
      node.find(".snippet-description").first().text() ||
        node.find(".snippet-content").first().text() ||
        node.find(".description").first().text(),
    );

    seen.add(target);
    results.push({ title, url: target, snippet });
  });

  return results;
}

export const brave: Engine = {
  id: "brave",
  name: "Brave Search",
  homepage: "https://search.brave.com",
  description: "Brave 网页结果；配置 BRAVE_API_KEY 后走官方 API，否则抓取网页（易被风控）",
  categories: ["web"],
  defaultEnabled: false,
  requiresEnv: "BRAVE_API_KEY（推荐）",
  mode: "html",
  async search(ctx): Promise<EngineResult[]> {
    const apiKey = getEnv().braveApiKey;
    if (apiKey) return searchViaApi(ctx, apiKey);
    return searchViaHtml(ctx);
  },
};
