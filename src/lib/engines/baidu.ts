import { load } from "cheerio";
import { EngineError, type Engine, type EngineResult } from "./types";
import { DESKTOP_UA, fetchText } from "./http";
import { cleanText, toAbsoluteUrl } from "./parse";

function resolveBaiduUrl(link: { attr(name: string): string | undefined }): string | null {
  const landUrl = link.attr("data-landurl") ?? link.attr("mu");
  const direct = toAbsoluteUrl(landUrl, "https://www.baidu.com");
  if (direct) return direct;

  const href = link.attr("href");
  const target = toAbsoluteUrl(href, "https://www.baidu.com");
  if (!target) return null;

  // Baidu 的 /link?url= 是加密跳转，保留它不如直接用真实落地页；
  // 没有 data-landurl 时只能退回跳转链接。
  return target;
}

/** 解析百度网页结果，独立导出便于测试 */
export function parseBaiduHtml(html: string, limit: number): EngineResult[] {
  const $ = load(html);
  const results: EngineResult[] = [];
  const seen = new Set<string>();

  $("div.result, div.c-container").each((_, element) => {
    if (results.length >= limit) return;
    const node = $(element);
    const link = node.find("h3 a").first();
    const target = resolveBaiduUrl(link);
    if (!target || seen.has(target)) return;

    const title = cleanText(link.text());
    if (!title) return;

    const snippet = cleanText(
      node.find(".c-abstract").first().text() ||
        node.find("[class*='content-right']").first().text() ||
        node.find(".c-span-last").first().text(),
    );

    seen.add(target);
    results.push({ title, url: target, snippet });
  });

  return results;
}

async function resolveBaiduRedirects(
  results: EngineResult[],
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<EngineResult[]> {
  const resolved = await Promise.all(
    results.map(async (result) => {
      if (!/^https?:\/\/[^/]*baidu\.com\/link/i.test(result.url)) return result;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(2500, timeoutMs));
      const onAbort = () => controller.abort();
      signal?.addEventListener("abort", onAbort, { once: true });

      try {
        const response = await fetch(result.url, {
          method: "HEAD",
          redirect: "manual",
          headers: { "user-agent": DESKTOP_UA },
          signal: controller.signal,
          cache: "no-store",
        });
        const location = response.headers.get("location");
        const target = toAbsoluteUrl(location ?? "", "https://www.baidu.com");
        return target ? { ...result, url: target } : result;
      } catch {
        return result;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
      }
    }),
  );

  const seen = new Set<string>();
  return resolved.filter((result) => {
    if (seen.has(result.url)) return false;
    seen.add(result.url);
    return true;
  });
}

export const baidu: Engine = {
  id: "baidu",
  name: "百度",
  homepage: "https://www.baidu.com",
  description: "百度网页搜索（国内出口可用；数据中心 IP 可能触发安全验证）",
  categories: ["web"],
  defaultEnabled: true,
  mode: "html",
  async search(ctx): Promise<EngineResult[]> {
    const url = new URL("https://www.baidu.com/s");
    url.searchParams.set("wd", ctx.query);
    url.searchParams.set("rn", String(Math.min(20, Math.max(10, ctx.limit))));
    url.searchParams.set("ie", "utf-8");
    if (ctx.page > 1) url.searchParams.set("pn", String((ctx.page - 1) * 10));

    const response = await fetchText(url.toString(), {
      timeoutMs: ctx.timeoutMs,
      signal: ctx.signal,
      headers: { accept: "text/html,application/xhtml+xml" },
    });

    const looksBlocked =
      /百度安全验证|安全验证|wappass|请输入验证码/i.test(response.body) &&
      !/class="result/.test(response.body);
    if (looksBlocked) {
      throw new EngineError("blocked", "百度触发了安全验证");
    }

    const parsed = parseBaiduHtml(response.body, ctx.limit);
    return resolveBaiduRedirects(parsed, ctx.timeoutMs, ctx.signal);
  },
};
