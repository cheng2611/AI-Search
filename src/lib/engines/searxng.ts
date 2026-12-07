import { EngineError, type Engine, type EngineResult } from "./types";
import { fetchText } from "./http";
import { cleanText, toAbsoluteUrl } from "./parse";
import { getEnv } from "../env";

interface SearxngResponse {
  results?: {
    title?: string;
    url?: string;
    content?: string;
    publishedDate?: string;
    engine?: string;
  }[];
}

/**
 * 可选上游：自建 / 公共 SearXNG 实例（需在 settings.yml 中开启 json 格式）。
 * 对 Vercel 上被目标引擎风控的场景，这是最省事的兜底方案。
 */
export const searxng: Engine = {
  id: "searxng",
  name: "SearXNG 上游",
  homepage: "https://searxng.org",
  description: "把请求转发到你自己的 SearXNG 实例（需配置 SEARXNG_URL 且开启 JSON 输出）",
  categories: ["web"],
  defaultEnabled: false,
  requiresEnv: "SEARXNG_URL",
  mode: "upstream",
  async search(ctx): Promise<EngineResult[]> {
    const base = getEnv().searxngUrl;
    if (!base) throw new EngineError("config", "未配置 SEARXNG_URL");

    let baseUrl: URL;
    try {
      baseUrl = new URL(base);
    } catch {
      throw new EngineError("config", "SEARXNG_URL 不是合法 URL");
    }
    if (baseUrl.protocol !== "http:" && baseUrl.protocol !== "https:") {
      throw new EngineError("config", "SEARXNG_URL 只支持 http/https");
    }

    const url = new URL(`${baseUrl.toString().replace(/\/+$/, "")}/search`);
    url.searchParams.set("q", ctx.query);
    url.searchParams.set("format", "json");
    url.searchParams.set("language", ctx.lang);
    url.searchParams.set("pageno", String(ctx.page));
    url.searchParams.set("safesearch", String(ctx.safeSearch));
    if (ctx.timeRange) url.searchParams.set("time_range", ctx.timeRange);
    const selectedEngines = getEnv().searxngEngines;
    if (selectedEngines.length > 0) {
      url.searchParams.set("engines", selectedEngines.join(","));
    }

    const response = await fetchText(url.toString(), {
      timeoutMs: ctx.timeoutMs,
      signal: ctx.signal,
      headers: { accept: "application/json" },
    });

    let payload: SearxngResponse;
    try {
      payload = JSON.parse(response.body) as SearxngResponse;
    } catch {
      throw new EngineError(
        "parse",
        "SearXNG 返回了非 JSON 响应，请确认实例已开启 json 格式输出",
      );
    }

    if (!Array.isArray(payload.results)) {
      throw new EngineError("parse", "SearXNG 响应缺少 results 字段");
    }

    const results: EngineResult[] = [];
    for (const item of payload.results) {
      const target = toAbsoluteUrl(item.url, base);
      const title = cleanText(item.title ?? "");
      if (!target || !title) continue;
      results.push({
        title,
        url: target,
        snippet: cleanText(item.content ?? ""),
        publishedAt: item.publishedDate,
      });
      if (results.length >= ctx.limit) break;
    }

    return results;
  },
};
