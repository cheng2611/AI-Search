import { EngineError, type Engine, type EngineResult } from "./types";
import { fetchText } from "./http";
import { parseHtmlResults, toAbsoluteUrl } from "./parse";

function unwrapGoogleUrl(href: string): string | null {
  const absolute = toAbsoluteUrl(href, "https://www.google.com");
  if (!absolute) return null;
  try {
    const url = new URL(absolute);
    if (url.hostname.endsWith("google.com") && url.pathname === "/url") {
      const target = url.searchParams.get("q") ?? url.searchParams.get("url");
      return target ? toAbsoluteUrl(target, "https://www.google.com") : null;
    }
    return absolute;
  } catch {
    return null;
  }
}

export const google: Engine = {
  id: "google",
  name: "Google",
  homepage: "https://www.google.com",
  description: "Google 网页搜索（部分出口会要求 JS/同意页，可能被标记为 blocked）",
  categories: ["web"],
  defaultEnabled: true,
  mode: "html",
  async search(ctx): Promise<EngineResult[]> {
    const url = new URL("https://www.google.com/search");
    url.searchParams.set("q", ctx.query);
    url.searchParams.set("num", String(Math.min(20, ctx.limit)));
    url.searchParams.set("hl", ctx.lang.split("-")[0] || "en");
    url.searchParams.set("gl", "us");

    const response = await fetchText(url.toString(), {
      timeoutMs: ctx.timeoutMs,
      signal: ctx.signal,
      headers: { accept: "text/html,application/xhtml+xml" },
    });

    const looksBlocked =
      /enablejs|consent\.google|Before you continue|unusual traffic/i.test(response.body) &&
      !/class="g"|class="MjjYud"/.test(response.body);
    if (looksBlocked) {
      throw new EngineError("blocked", "Google 要求 JavaScript / 同意页");
    }

    const parsed = parseHtmlResults(
      response.body,
      {
        item: "div.g, div.MjjYud",
        title: "h3",
        link: "a[href]",
        snippet: ["div.VwiC3b", "span.aCOpRe", ".IsZvec"],
        baseUrl: "https://www.google.com",
      },
      ctx.limit,
    );

    return parsed
      .map((result) => {
        const target = unwrapGoogleUrl(result.url);
        return target ? { ...result, url: target } : null;
      })
      .filter((result): result is EngineResult => result !== null);
  },
};
