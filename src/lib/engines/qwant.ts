import { EngineError, type Engine, type EngineResult } from "./types";
import { fetchText } from "./http";
import { cleanText, toAbsoluteUrl } from "./parse";

interface QwantResponse {
  status?: string;
  data?: {
    result?: {
      items?: {
        title?: string;
        url?: string;
        desc?: string;
        description?: string;
      }[];
    };
  };
}

export const qwant: Engine = {
  id: "qwant",
  name: "Qwant",
  homepage: "https://www.qwant.com",
  description: "Qwant 网页搜索 JSON API（数据中心 IP 可能返回 403）",
  categories: ["web"],
  defaultEnabled: true,
  mode: "api",
  async search(ctx): Promise<EngineResult[]> {
    const url = new URL("https://api.qwant.com/v3/search/web");
    url.searchParams.set("q", ctx.query);
    url.searchParams.set("count", String(Math.min(20, ctx.limit)));
    url.searchParams.set("locale", ctx.lang.toLowerCase().startsWith("zh") ? "zh_CN" : "en_US");
    url.searchParams.set("offset", String((ctx.page - 1) * 10));
    url.searchParams.set("device", "desktop");
    url.searchParams.set("safesearch", ctx.safeSearch >= 1 ? "1" : "0");

    const response = await fetchText(url.toString(), {
      timeoutMs: ctx.timeoutMs,
      signal: ctx.signal,
      headers: { accept: "application/json" },
    });

    let payload: QwantResponse;
    try {
      payload = JSON.parse(response.body) as QwantResponse;
    } catch {
      throw new EngineError("parse", "Qwant 返回了非 JSON 响应");
    }

    if (payload.status !== "success") {
      throw new EngineError("blocked", "Qwant 拒绝了请求");
    }

    const results: EngineResult[] = [];
    const seen = new Set<string>();
    for (const item of payload.data?.result?.items ?? []) {
      const target = toAbsoluteUrl(item.url, "https://www.qwant.com");
      const title = cleanText(item.title ?? "");
      if (!target || !title || seen.has(target)) continue;
      seen.add(target);
      results.push({
        title,
        url: target,
        snippet: cleanText(item.desc ?? item.description ?? ""),
      });
      if (results.length >= ctx.limit) break;
    }

    return results;
  },
};
