import { load } from "cheerio";
import { EngineError, type Engine, type EngineResult } from "./types";
import { fetchText } from "./http";
import { cleanText, unwrapRedirect } from "./parse";

function ddgRegion(lang: string): string {
  const value = lang.toLowerCase();
  if (value.startsWith("zh-tw") || value.includes("hant")) return "tw-tzh";
  if (value.startsWith("zh")) return "cn-zh";
  if (value.startsWith("en-gb")) return "uk-en";
  if (value.startsWith("en")) return "us-en";
  if (value.startsWith("ja")) return "jp-jp";
  if (value.startsWith("ko")) return "kr-kr";
  if (value.startsWith("de")) return "de-de";
  if (value.startsWith("fr")) return "fr-fr";
  if (value.startsWith("es")) return "es-es";
  if (value.startsWith("ru")) return "ru-ru";
  if (value.startsWith("pt")) return "pt-pt";
  if (value.startsWith("it")) return "it-it";
  if (value.startsWith("nl")) return "nl-nl";
  return "wt-wt";
}

function ddgTimeFilter(range: string | undefined): string | null {
  switch (range) {
    case "day":
      return "d";
    case "week":
      return "w";
    case "month":
      return "m";
    case "year":
      return "y";
    default:
      return null;
  }
}

export const duckduckgo: Engine = {
  id: "duckduckgo",
  name: "DuckDuckGo",
  homepage: "https://duckduckgo.com",
  description: "DuckDuckGo 网页结果（HTML 端点，无需 API Key）",
  categories: ["web"],
  defaultEnabled: true,
  mode: "html",
  async search(ctx): Promise<EngineResult[]> {
    const form = new URLSearchParams({
      q: ctx.query,
      kl: ddgRegion(ctx.lang),
      b: "",
    });
    const timeFilter = ddgTimeFilter(ctx.timeRange);
    if (timeFilter) form.set("df", timeFilter);
    if (ctx.safeSearch >= 1) form.set("p", "1");
    if (ctx.page > 1) form.set("s", String((ctx.page - 1) * 10));

    const response = await fetchText("https://html.duckduckgo.com/html/", {
      method: "POST",
      body: form,
      timeoutMs: ctx.timeoutMs,
      signal: ctx.signal,
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "text/html,application/xhtml+xml",
      },
    });

    const looksBlocked =
      /anomaly-modal|challenge-form|cc=botnet|captcha/i.test(response.body) &&
      !/result__a/.test(response.body);
    if (looksBlocked) {
      throw new EngineError("blocked", "DuckDuckGo 触发了人机验证");
    }

    const $ = load(response.body);
    const results: EngineResult[] = [];
    const seen = new Set<string>();

    $(".result").each((_, element) => {
      if (results.length >= ctx.limit) return;
      const node = $(element);
      if (node.hasClass("result--ad")) return;

      const link = node.find("a.result__a").first();
      const href = link.attr("href");
      const url = unwrapRedirect(href ?? "", "https://duckduckgo.com", ["duckduckgo.com"]);
      if (!url || seen.has(url) || /duckduckgo\.com\/y\.js/.test(url)) return;

      const title = cleanText(link.text());
      if (!title) return;

      const snippet = cleanText(
        node.find(".result__snippet").first().text() || node.find(".result__snippet").text(),
      );

      seen.add(url);
      results.push({ title, url, snippet });
    });

    if (results.length === 0) {
      // 兼容旧版 web-result 结构
      $(".web-result").each((_, element) => {
        if (results.length >= ctx.limit) return;
        const node = $(element);
        const link = node.find("a.result__a").first();
        const url = unwrapRedirect(link.attr("href") ?? "", "https://duckduckgo.com", ["duckduckgo.com"]);
        if (!url || seen.has(url)) return;
        const title = cleanText(link.text());
        if (!title) return;
        seen.add(url);
        results.push({
          title,
          url,
          snippet: cleanText(node.find(".result__snippet").text()),
        });
      });
    }

    return results;
  },
};
