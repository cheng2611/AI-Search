import { EngineError, type Engine, type EngineResult, type TimeRange } from "./types";
import { fetchText } from "./http";
import { cleanText, decodeEntities, stripTags, toAbsoluteUrl } from "./parse";

function extractXmlTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  if (!match) return "";
  let value = match[1].trim();
  const cdata = value.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  if (cdata) value = cdata[1].trim();
  return value;
}

/** 解析 Bing 的 RSS 输出（format=rss），独立导出便于单元测试 */
export function parseBingRss(xml: string, limit: number): EngineResult[] {
  const blocks = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)];
  const results: EngineResult[] = [];
  const seen = new Set<string>();

  for (const block of blocks) {
    if (results.length >= limit) break;
    const rawTitle = extractXmlTag(block[1], "title");
    const rawLink = extractXmlTag(block[1], "link");
    const rawDescription = extractXmlTag(block[1], "description");
    const rawPubDate = extractXmlTag(block[1], "pubDate");

    const url = toAbsoluteUrl(decodeEntities(rawLink), "https://www.bing.com");
    if (!url || seen.has(url)) continue;

    const title = cleanText(decodeEntities(rawTitle));
    if (!title) continue;

    let publishedAt: string | undefined;
    if (rawPubDate) {
      const date = new Date(rawPubDate);
      if (!Number.isNaN(date.getTime())) publishedAt = date.toISOString();
    }

    seen.add(url);
    results.push({
      title,
      url,
      snippet: stripTags(decodeEntities(rawDescription)),
      publishedAt,
    });
  }

  return results;
}

function bingFilters(range: TimeRange | undefined): string | null {
  switch (range) {
    case "day":
      return 'ex1:"ez1"';
    case "week":
      return 'ex1:"ez2"';
    case "month":
      return 'ex1:"ez3"';
    default:
      return null;
  }
}

export const bing: Engine = {
  id: "bing",
  name: "Bing",
  homepage: "https://www.bing.com",
  description: "Bing 网页结果（RSS 输出，无需 API Key）",
  categories: ["web"],
  defaultEnabled: true,
  mode: "html",
  async search(ctx): Promise<EngineResult[]> {
    const url = new URL("https://www.bing.com/search");
    url.searchParams.set("q", ctx.query);
    url.searchParams.set("format", "rss");
    url.searchParams.set("count", String(Math.min(30, ctx.limit + 5)));
    url.searchParams.set("mkt", ctx.lang);
    url.searchParams.set("setlang", ctx.lang.split("-")[0] || "zh");
    if (ctx.page > 1) url.searchParams.set("first", String((ctx.page - 1) * 10 + 1));
    if (ctx.safeSearch === 2) url.searchParams.set("adlt", "strict");
    else if (ctx.safeSearch === 1) url.searchParams.set("adlt", "moderate");
    const filters = bingFilters(ctx.timeRange);
    if (filters) url.searchParams.set("filters", filters);

    const response = await fetchText(url.toString(), {
      timeoutMs: ctx.timeoutMs,
      signal: ctx.signal,
      headers: { accept: "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8" },
    });

    if (!/<rss[\s>]/i.test(response.body)) {
      if (/captcha|unusual traffic|verify you are human/i.test(response.body)) {
        throw new EngineError("blocked", "Bing 触发了人机验证");
      }
      throw new EngineError("parse", "Bing 未返回 RSS 结果");
    }

    return parseBingRss(response.body, ctx.limit);
  },
};
