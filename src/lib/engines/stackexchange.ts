import { EngineError, type Engine, type EngineResult } from "./types";
import { fetchText } from "./http";
import { cleanText, decodeEntities, stripTags } from "./parse";

interface StackExchangeResponse {
  items?: {
    title?: string;
    link?: string;
    body?: string;
    score?: number;
    answer_count?: number;
    is_answered?: boolean;
    creation_date?: number;
  }[];
  error_message?: string;
  error_name?: string;
}

export const stackexchange: Engine = {
  id: "stackexchange",
  name: "Stack Overflow",
  homepage: "https://stackoverflow.com",
  description: "Stack Overflow 问答搜索（官方 API，无需 Key，配额按 IP 计算）",
  categories: ["it"],
  defaultEnabled: true,
  mode: "api",
  async search(ctx): Promise<EngineResult[]> {
    const url = new URL("https://api.stackexchange.com/2.3/search/advanced");
    url.searchParams.set("order", "desc");
    url.searchParams.set("sort", "relevance");
    url.searchParams.set("q", ctx.query);
    url.searchParams.set("site", "stackoverflow");
    url.searchParams.set("pagesize", String(Math.min(10, Math.max(1, ctx.limit))));
    url.searchParams.set("filter", "withbody");

    const response = await fetchText(url.toString(), {
      timeoutMs: ctx.timeoutMs,
      signal: ctx.signal,
      headers: { accept: "application/json" },
    });

    let payload: StackExchangeResponse;
    try {
      payload = JSON.parse(response.body) as StackExchangeResponse;
    } catch {
      throw new EngineError("parse", "Stack Exchange 返回了非 JSON 响应");
    }

    if (payload.error_message) {
      throw new EngineError("blocked", `Stack Exchange API：${payload.error_message}`);
    }

    const results: EngineResult[] = [];
    for (const item of payload.items ?? []) {
      const title = cleanText(decodeEntities(item.title ?? ""));
      const target = item.link;
      if (!title || !target) continue;
      const bodyText = stripTags(item.body ?? "").slice(0, 300);
      const meta = `评分 ${item.score ?? 0} · ${item.answer_count ?? 0} 个回答${item.is_answered ? " · 已解决" : ""}`;
      results.push({
        title,
        url: target,
        snippet: bodyText ? `${bodyText}（${meta}）` : meta,
        publishedAt: item.creation_date ? new Date(item.creation_date * 1000).toISOString() : undefined,
      });
    }

    return results;
  },
};
