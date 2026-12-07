import { load } from "cheerio";
import type { EngineResult } from "./types";

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  ldquo: "“",
  rdquo: "”",
  copy: "©",
  reg: "®",
  trade: "™",
};

/** 解码 HTML 实体（含数字实体），用于 RSS / JSON 中的转义文本 */
export function decodeEntities(input: string): string {
  if (!input) return "";
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, code: string) => {
    if (code.startsWith("#")) {
      const isHex = code[1]?.toLowerCase() === "x";
      const value = Number.parseInt(code.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (Number.isFinite(value) && value > 0 && value <= 0x10ffff) {
        try {
          return String.fromCodePoint(value);
        } catch {
          return match;
        }
      }
      return match;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}

export function cleanText(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

/** 去掉 HTML 标签并解码实体 */
export function stripTags(input: string): string {
  if (!input) return "";
  try {
    const $ = load(`<div id="__root__">${input}</div>`);
    return cleanText($("#__root__").text());
  } catch {
    return cleanText(decodeEntities(input.replace(/<[^>]*>/g, " ")));
  }
}

/** 把可能是相对路径的链接转成绝对 http(s) URL；非法链接返回 null */
export function toAbsoluteUrl(href: string | undefined, base: string): string | null {
  if (!href) return null;
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("javascript:")) return null;
  try {
    const url = new URL(trimmed, base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** 从形如 //duckduckgo.com/l/?uddg=https%3A%2F%2F... 的跳转链接中取出真实地址 */
export function unwrapRedirect(href: string, base: string, redirectHosts: string[]): string | null {
  const absolute = toAbsoluteUrl(href, base);
  if (!absolute) return null;
  try {
    const url = new URL(absolute);
    const isRedirectHost = redirectHosts.some(
      (host) => url.hostname === host || url.hostname.endsWith(`.${host}`),
    );
    if (isRedirectHost) {
      const target = url.searchParams.get("uddg") ?? url.searchParams.get("url") ?? url.searchParams.get("q");
      if (target) return toAbsoluteUrl(target, base);
      return null;
    }
    return absolute;
  } catch {
    return null;
  }
}

export interface HtmlResultSelectors {
  item: string;
  title: string;
  link: string;
  snippet: string[];
  baseUrl: string;
}

/** 通用 HTML 结果解析，供 Google/Yahoo/Startpage/Ecosia 这类结构相近的引擎复用 */
export function parseHtmlResults(
  html: string,
  selectors: HtmlResultSelectors,
  limit: number,
): EngineResult[] {
  const $ = load(html);
  const results: EngineResult[] = [];
  const seen = new Set<string>();

  $(selectors.item).each((_, element) => {
    if (results.length >= limit) return;
    const node = $(element);
    const link = node.find(selectors.link).first();
    const target = toAbsoluteUrl(link.attr("href"), selectors.baseUrl);
    if (!target || seen.has(target)) return;

    const title = cleanText(node.find(selectors.title).first().text() || link.text());
    if (!title) return;

    let snippet = "";
    for (const selector of selectors.snippet) {
      snippet = cleanText(node.find(selector).first().text());
      if (snippet) break;
    }

    seen.add(target);
    results.push({ title, url: target, snippet });
  });

  return results;
}
