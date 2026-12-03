import { load } from "cheerio";
import { EngineError, type Engine, type EngineResult } from "./types";
import { fetchText } from "./http";
import { cleanText, toAbsoluteUrl } from "./parse";

export const mojeek: Engine = {
  id: "mojeek",
  name: "Mojeek",
  homepage: "https://www.mojeek.com",
  description: "Mojeek 独立索引（网页抓取，对数据中心 IP 相对友好）",
  categories: ["web"],
  defaultEnabled: true,
  mode: "html",
  async search(ctx): Promise<EngineResult[]> {
    const url = new URL("https://www.mojeek.com/search");
    url.searchParams.set("q", ctx.query);
    if (ctx.safeSearch >= 1) url.searchParams.set("safe", "1");
    if (ctx.page > 1) url.searchParams.set("s", String((ctx.page - 1) * 10 + 1));

    const response = await fetchText(url.toString(), {
      timeoutMs: ctx.timeoutMs,
      signal: ctx.signal,
      headers: { accept: "text/html,application/xhtml+xml" },
    });

    if (/captcha|unusual traffic|access denied/i.test(response.body) && !/results-standard/.test(response.body)) {
      throw new EngineError("blocked", "Mojeek 触发了风控");
    }

    const $ = load(response.body);
    const results: EngineResult[] = [];
    const seen = new Set<string>();

    $("ul.results-standard > li").each((_, element) => {
      if (results.length >= ctx.limit) return;
      const node = $(element);

      const headingLink = node.find("h2 a").first();
      const link = headingLink.length > 0 ? headingLink : node.find("a.title").first();
      const href = link.attr("href");
      const target = toAbsoluteUrl(href, "https://www.mojeek.com");
      if (!target || seen.has(target)) return;

      const title = cleanText(link.text());
      if (!title) return;

      const snippet = cleanText(node.find("p.s").first().text() || node.find(".s").first().text());
      seen.add(target);
      results.push({ title, url: target, snippet });
    });

    return results;
  },
};
