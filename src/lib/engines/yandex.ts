import { load } from "cheerio";
import { EngineError, type Engine, type EngineResult } from "./types";
import { fetchText } from "./http";
import { cleanText, toAbsoluteUrl } from "./parse";

function isYandexRedirect(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.endsWith("yandex.com") || host.endsWith("yandex.ru") || host.endsWith("yandex.net");
  } catch {
    return true;
  }
}

/** 解析 Yandex 网页结果，独立导出便于测试 */
export function parseYandexHtml(html: string, limit: number): EngineResult[] {
  const $ = load(html);
  const results: EngineResult[] = [];
  const seen = new Set<string>();

  $("li.serp-item, div.serp-item, div.Organic").each((_, element) => {
    if (results.length >= limit) return;
    const node = $(element);
    const link = node
      .find("a.OrganicTitle-Link, a.OrganicTitle-Link_theme_normal, h2 a, a.Link_theme_outer")
      .first();
    const target = toAbsoluteUrl(link.attr("href"), "https://yandex.com");
    if (!target || isYandexRedirect(target) || seen.has(target)) return;

    const title = cleanText(link.text() || node.find("h2").first().text());
    if (!title) return;

    const snippet = cleanText(
      node.find(".OrganicTextContentSpan").first().text() ||
        node.find(".OrganicText").first().text() ||
        node.find(".TextContainer").first().text(),
    );

    seen.add(target);
    results.push({ title, url: target, snippet });
  });

  return results;
}

export const yandex: Engine = {
  id: "yandex",
  name: "Yandex",
  homepage: "https://yandex.com",
  description: "Yandex 网页搜索（海外出口可能可用；数据中心 IP 可能触发验证码）",
  categories: ["web"],
  defaultEnabled: true,
  mode: "html",
  async search(ctx): Promise<EngineResult[]> {
    const url = new URL("https://yandex.com/search/");
    url.searchParams.set("text", ctx.query);
    if (ctx.page > 1) url.searchParams.set("p", String(ctx.page - 1));

    const response = await fetchText(url.toString(), {
      timeoutMs: ctx.timeoutMs,
      signal: ctx.signal,
      headers: {
        accept: "text/html,application/xhtml+xml",
        "accept-language": "zh-CN,zh;q=0.9,en;q=0.8",
      },
    });

    const looksBlocked =
      /SmartCaptcha|Verification|Подтвердите|captcha/i.test(response.body) &&
      !/serp-item|class="Organic/i.test(response.body);
    if (looksBlocked) {
      throw new EngineError("blocked", "Yandex 触发了验证码");
    }

    return parseYandexHtml(response.body, ctx.limit);
  },
};
