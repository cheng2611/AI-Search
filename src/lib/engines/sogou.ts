import { load } from "cheerio";
import { EngineError, type Engine, type EngineResult } from "./types";
import { fetchText } from "./http";
import { cleanText, toAbsoluteUrl } from "./parse";

/** 解析搜狗网页结果，独立导出便于测试 */
export function parseSogouHtml(html: string, limit: number): EngineResult[] {
  const $ = load(html);
  const results: EngineResult[] = [];
  const seen = new Set<string>();

  $("div.vrwrap").each((_, element) => {
    if (results.length >= limit) return;
    const node = $(element);
    const link = node.find("h3 a").first();
    const href = link.attr("href");
    const target = toAbsoluteUrl(href, "https://www.sogou.com");
    if (!target || seen.has(target)) return;

    const title = cleanText(link.text());
    if (!title) return;

    const snippet = cleanText(
      node.find(".base-ellipsis").first().text() ||
        node.find(".str-text-info").first().text() ||
        node.find(".text-layout").first().text(),
    );

    seen.add(target);
    results.push({ title, url: target, snippet });
  });

  return results;
}

export const sogou: Engine = {
  id: "sogou",
  name: "搜狗",
  homepage: "https://www.sogou.com",
  description: "搜狗网页搜索（国内出口可用，中文内容覆盖较好）",
  categories: ["web"],
  defaultEnabled: true,
  mode: "html",
  async search(ctx): Promise<EngineResult[]> {
    const url = new URL("https://www.sogou.com/web");
    url.searchParams.set("query", ctx.query);
    url.searchParams.set("ie", "utf8");
    if (ctx.page > 1) url.searchParams.set("page", String(ctx.page));

    const response = await fetchText(url.toString(), {
      timeoutMs: ctx.timeoutMs,
      signal: ctx.signal,
      headers: { accept: "text/html,application/xhtml+xml" },
    });

    const looksBlocked =
      /antispider|验证码|安全验证|访问过于频繁/i.test(response.body) &&
      !/vrwrap/.test(response.body);
    if (looksBlocked) {
      throw new EngineError("blocked", "搜狗触发了安全验证");
    }

    return parseSogouHtml(response.body, ctx.limit);
  },
};
