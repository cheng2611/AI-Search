import { EngineError, type Engine, type EngineResult } from "./types";
import { fetchText } from "./http";
import { parseHtmlResults } from "./parse";

export const ecosia: Engine = {
  id: "ecosia",
  name: "Ecosia",
  homepage: "https://www.ecosia.org",
  description: "Ecosia 网页搜索（Bing 驱动，可能被 Firewall 403）",
  categories: ["web"],
  defaultEnabled: true,
  mode: "html",
  async search(ctx): Promise<EngineResult[]> {
    const url = new URL("https://www.ecosia.org/search");
    url.searchParams.set("q", ctx.query);
    if (ctx.page > 1) url.searchParams.set("p", String(ctx.page));

    const response = await fetchText(url.toString(), {
      timeoutMs: ctx.timeoutMs,
      signal: ctx.signal,
      headers: { accept: "text/html,application/xhtml+xml" },
    });

    if (/Firewall|access denied|captcha/i.test(response.body) && !/class="result"/.test(response.body)) {
      throw new EngineError("blocked", "Ecosia 触发了 Firewall");
    }

    return parseHtmlResults(
      response.body,
      {
        item: "article.result, div.result",
        title: "a.result__link, h2 a",
        link: "a[href]",
        snippet: [".result__snippet", ".result__description", ".result__body"],
        baseUrl: "https://www.ecosia.org",
      },
      ctx.limit,
    );
  },
};
