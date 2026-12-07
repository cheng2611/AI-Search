import { RRF_K } from "../constants";
import type { EngineResult } from "../engines/types";
import type { FusedResult } from "./types";

const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "yclid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "ref",
  "ref_src",
  "ref_url",
  "spm",
  "scm",
  "_openstat",
  "cmpid",
  "campaign",
  "mkt_tok",
  "trk",
  "trkcampaign",
]);

const TRACKING_PREFIXES = ["utm_", "vero_", "hsa_"];

/**
 * 生成用于去重的规范化 URL：
 * - 忽略 http/https 差异与 www 前缀
 * - 去掉锚点、跟踪参数，参数排序
 * - 去掉末尾斜杠
 */
export function canonicalizeUrl(raw: string): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;

    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const params = new URLSearchParams(url.search);

    for (const key of Array.from(params.keys())) {
      const lower = key.toLowerCase();
      if (TRACKING_PARAMS.has(lower)) {
        params.delete(key);
        continue;
      }
      if (TRACKING_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
        params.delete(key);
      }
    }

    params.sort();
    const query = params.toString();
    const path = url.pathname.replace(/\/+$/, "");

    return `${host}${path}${query ? `?${query}` : ""}`;
  } catch {
    return null;
  }
}

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

interface Bucket {
  result: FusedResult;
  engines: Set<string>;
  firstRank: number;
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/**
 * Reciprocal Rank Fusion + URL 去重 + 域名多样性。
 * score = Σ 1 / (k + rank_i)，不再叠加标题命中加权（旧实现的 0.006 会
 * 让单一来源的精确标题结果压过所有其他引擎，导致 Stack Overflow 霸榜）。
 */
export function fuseResults(
  groups: { engine: string; results: EngineResult[] }[],
  options: { limit: number; query?: string },
): FusedResult[] {
  const buckets = new Map<string, Bucket>();

  for (const group of groups) {
    const seenInEngine = new Set<string>();

    group.results.forEach((item, index) => {
      const key = canonicalizeUrl(item.url);
      if (!key || seenInEngine.has(key)) return;
      seenInEngine.add(key);

      const rrf = 1 / (RRF_K + index + 1);
      const existing = buckets.get(key);

      if (existing) {
        existing.result.score += rrf;
        if (!existing.engines.has(group.engine)) {
          existing.engines.add(group.engine);
          existing.result.engines.push(group.engine);
        }
        if (item.snippet.length > existing.result.snippet.length) {
          existing.result.snippet = item.snippet;
        }
        if (!existing.result.publishedAt && item.publishedAt) {
          existing.result.publishedAt = item.publishedAt;
        }
        existing.firstRank = Math.min(existing.firstRank, index);
        return;
      }

      buckets.set(key, {
        result: {
          title: item.title,
          url: item.url,
          snippet: item.snippet,
          engines: [group.engine],
          score: rrf,
          publishedAt: item.publishedAt,
        },
        engines: new Set([group.engine]),
        firstRank: index,
      });
    });
  }

  const fused = Array.from(buckets.values()).map((bucket) => {
    const result = bucket.result;
    result.score = Number(result.score.toFixed(6));
    result.engines = Array.from(bucket.engines);
    return { ...result, __firstRank: bucket.firstRank };
  });

  fused.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.engines.length !== a.engines.length) return b.engines.length - a.engines.length;
    if (a.__firstRank !== b.__firstRank) return a.__firstRank - b.__firstRank;
    return a.title.localeCompare(b.title);
  });

  // 域名多样性：同一站点最多 2 条，避免单一引擎/单一站点霸榜
  const selected: FusedResult[] = [];
  const domainCounts = new Map<string, number>();
  const MAX_PER_DOMAIN = 2;

  for (const item of fused) {
    const host = hostnameOf(item.url);
    const count = domainCounts.get(host) ?? 0;
    if (host && count >= MAX_PER_DOMAIN) continue;
    if (host) domainCounts.set(host, count + 1);
    selected.push(item);
    if (selected.length >= options.limit) break;
  }

  return selected;
}
