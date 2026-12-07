import { EngineError, type Engine, type EngineResult } from "./types";
import { fetchText } from "./http";
import { parseHtmlResults } from "./parse";

export const yahoo: Engine = {
  id: "yahoo",
  name: "Yahoo",
  homepage: "https://search.yahoo.com",
  description: "Yahoo 网页搜索（Bing 驱动，部分出口可能 500/风控）",
  categories: ["web"],
  defaultEnabled: true,
  mode: "html",
  async search(ctx): Promise<EngineResult[]> {
    const url = new URL("https://search.yahoo.com/search");
    url.searchParams.set("p", ctx.query);
    if (ctx.page > 1) url.searchParams.set("b", String((ctx.page - 1) * 10 + 1));

    const response = await fetchText(url.toString(), {
      timeoutMs: ctx.timeoutMs,
      signal: ctx.signal,
      headers: { accept: "text/html,application/xhtml+xml" },
    });

    if (/captcha|unusual traffic|verify you are human/i.test(response.body) && !/class="algo"/.test(response.body)) {
      throw new EngineError("blocked", "Yahoo 触发了风控");
    }

    return parseHtmlResults(
      response.body,
      {
        item: "div.algo, li div.dd",
        title: "h3",
        link: "h3 a[href]",
        snippet: [".compText", ".fc-falcon", ".aAbs"],
        baseUrl: "https://search.yahoo.com",
      },
      ctx.limit,
    );
  },
};
