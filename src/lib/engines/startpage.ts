import { EngineError, type Engine, type EngineResult } from "./types";
import { fetchText } from "./http";
import { parseHtmlResults } from "./parse";

export const startpage: Engine = {
  id: "startpage",
  name: "Startpage",
  homepage: "https://www.startpage.com",
  description: "Startpage 网页搜索（Google 结果代理，Anubis 挑战可能导致 blocked）",
  categories: ["web"],
  defaultEnabled: true,
  mode: "html",
  async search(ctx): Promise<EngineResult[]> {
    const url = new URL("https://www.startpage.com/sp/search");
    url.searchParams.set("query", ctx.query);
    if (ctx.page > 1) url.searchParams.set("page", String(ctx.page));

    const response = await fetchText(url.toString(), {
      timeoutMs: ctx.timeoutMs,
      signal: ctx.signal,
      headers: { accept: "text/html,application/xhtml+xml" },
    });

    const looksBlocked =
      /Verifying your request|Anubis|enable JavaScript|captcha/i.test(response.body) &&
      !/w-gl__result/.test(response.body);
    if (looksBlocked) {
      throw new EngineError("blocked", "Startpage 触发了 Anubis/JS 挑战");
    }

    return parseHtmlResults(
      response.body,
      {
        item: ".w-gl__result",
        title: ".w-gl__result-title",
        link: "a.w-gl__result-title, a[href]",
        snippet: [".w-gl__description", ".w-gl__result-description"],
        baseUrl: "https://www.startpage.com",
      },
      ctx.limit,
    );
  },
};
