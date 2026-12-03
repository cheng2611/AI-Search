import { EngineError, type Engine, type EngineResult } from "./types";
import { BOT_UA, fetchText } from "./http";
import { stripTags } from "./parse";

interface WikipediaResponse {
  query?: {
    search?: {
      title: string;
      snippet: string;
      timestamp?: string;
    }[];
  };
  error?: { code?: string; info?: string };
}

function wikipediaLanguage(lang: string): string {
  const value = lang.toLowerCase();
  if (value.startsWith("zh")) return "zh";
  const base = value.split("-")[0];
  return /^[a-z]{2,3}$/.test(base) ? base : "en";
}

export const wikipedia: Engine = {
  id: "wikipedia",
  name: "Wikipedia",
  homepage: "https://www.wikipedia.org",
  description: "维基百科条目搜索（官方 MediaWiki API，稳定且无需 Key）",
  categories: ["reference"],
  defaultEnabled: true,
  mode: "api",
  async search(ctx): Promise<EngineResult[]> {
    const language = wikipediaLanguage(ctx.lang);
    const url = new URL(`https://${language}.wikipedia.org/w/api.php`);
    url.searchParams.set("action", "query");
    url.searchParams.set("list", "search");
    url.searchParams.set("srsearch", ctx.query);
    url.searchParams.set("srlimit", String(Math.min(10, Math.max(1, ctx.limit))));
    url.searchParams.set("srprop", "snippet|timestamp");
    url.searchParams.set("format", "json");
    url.searchParams.set("utf8", "1");

    const response = await fetchText(url.toString(), {
      timeoutMs: ctx.timeoutMs,
      signal: ctx.signal,
      headers: { accept: "application/json", "user-agent": BOT_UA },
    });

    let payload: WikipediaResponse;
    try {
      payload = JSON.parse(response.body) as WikipediaResponse;
    } catch {
      throw new EngineError("parse", "Wikipedia 返回了非 JSON 响应");
    }

    if (payload.error) {
      throw new EngineError("http", payload.error.info ?? payload.error.code ?? "Wikipedia API 错误");
    }

    const results: EngineResult[] = [];
    for (const item of payload.query?.search ?? []) {
      const title = item.title?.trim();
      if (!title) continue;
      const pageUrl = `https://${language}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;
      results.push({
        title,
        url: pageUrl,
        snippet: stripTags(item.snippet ?? ""),
        publishedAt: item.timestamp,
      });
    }

    return results;
  },
};
