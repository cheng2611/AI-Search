import { load } from "cheerio";
import { EngineError, type Engine, type EngineResult } from "./types";
import { fetchText, MOBILE_UA } from "./http";
import { cleanText, toAbsoluteUrl } from "./parse";

function resolve360Url(href: string | undefined): string | null {
  const absolute = toAbsoluteUrl(href, "https://m.so.com");
  if (!absolute) return null;

  try {
    const url = new URL(absolute);
    if (url.hostname.endsWith("so.com") && url.pathname === "/jump") {
      const target = url.searchParams.get("u");
      return target ? toAbsoluteUrl(target, "https://m.so.com") : null;
    }
    return absolute;
  } catch {
    return null;
  }
}

/** 解析 360 移动版结果，独立导出便于测试 */
export function parse360Html(html: string, limit: number): EngineResult[] {
  const $ = load(html);
  const results: EngineResult[] = [];
  const seen = new Set<string>();

  $("div.res-list, li.res-list").each((_, element) => {
    if (results.length >= limit) return;
    const node = $(element);
    const titleNode = node.find(".res-title").first();
    const nestedLink = titleNode.find("a").first();
    const link = titleNode.closest("a").length > 0
      ? titleNode.closest("a")
      : nestedLink.length > 0
        ? nestedLink
        : node.find("a.alink, h3 a").first();
    const target = resolve360Url(link.attr("href"));
    if (!target || seen.has(target)) return;

    const title = cleanText(titleNode.text() || link.text());
    if (!title) return;

    const snippet = cleanText(
      node.find(".summary").first().text() ||
        node.find(".res-desc").first().text() ||
        node.find(".res-con").first().text(),
    );

    seen.add(target);
    results.push({ title, url: target, snippet });
  });

  return results;
}

export const so360: Engine = {
  id: "so360",
  name: "360 搜索",
  homepage: "https://www.so.com",
  description: "360 搜索移动版（国内出口可用，中文内容覆盖较好）",
  categories: ["web"],
  defaultEnabled: true,
  mode: "html",
  async search(ctx): Promise<EngineResult[]> {
    const url = new URL("https://m.so.com/s");
    url.searchParams.set("q", ctx.query);
    if (ctx.page > 1) url.searchParams.set("pn", String((ctx.page - 1) * 10 + 1));

    const response = await fetchText(url.toString(), {
      timeoutMs: ctx.timeoutMs,
      signal: ctx.signal,
      headers: {
        "user-agent": MOBILE_UA,
        accept: "text/html,application/xhtml+xml",
      },
    });

    const looksBlocked =
      /请输入验证码|访问过于频繁|安全验证|验证码/i.test(response.body) &&
      !/res-list/.test(response.body);
    if (looksBlocked) {
      throw new EngineError("blocked", "360 搜索触发了安全验证");
    }

    return parse360Html(response.body, ctx.limit);
  },
};
