import { createHash } from "node:crypto";
import {
  DEFAULT_RESULTS_PER_PAGE,
  MAX_PAGE,
  MAX_QUERY_LENGTH,
  MAX_RESULTS_PER_PAGE,
} from "../constants";
import { cacheGet, cacheSet } from "../cache";
import { getEnv } from "../env";
import { resolveEngines } from "../engines";
import { EngineError, type Engine, type EngineResult, type SafeSearch, type TimeRange } from "../engines/types";
import { enrichWithSummaries } from "../page-summary";
import { getEngineSettings } from "../settings";
import { canonicalizeUrl, fuseResults, normalizeTitle } from "./rank";
import type { EngineRun, EngineRunStatus, SearchResponsePayload } from "./types";

export type { EngineRun, EngineRunStatus, SearchResponsePayload } from "./types";

export class SearchInputError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "SearchInputError";
    this.code = code;
  }
}

export interface SearchOptions {
  query: string;
  engines?: string[];
  lang?: string;
  safeSearch?: SafeSearch;
  timeRange?: TimeRange;
  page?: number;
  limit?: number;
  noCache?: boolean;
  /** 是否抓取 Top N 结果页正文，补充 sources[].summary（DSH 格式使用） */
  includeSummaries?: boolean;
  /** 显式指定的 engines 是否仍需服从 SEARCH_ENGINES，默认 true；后台连通性测试传 false */
  respectSettings?: boolean;
  requestId: string;
  signal?: AbortSignal;
}

interface EngineRunInternal extends EngineRun {
  results: EngineResult[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function normalizeLang(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  const trimmed = value.trim().slice(0, 16);
  if (!/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(trimmed)) return fallback;
  return trimmed;
}

function normalizeSafeSearch(value: number | undefined): SafeSearch {
  if (value === 0 || value === 1 || value === 2) return value;
  return 1;
}

function queryTokens(query: string): string[] {
  return Array.from(
    new Set(
      normalizeTitle(query)
        .split(" ")
        .filter((token) => token.length >= 2),
    ),
  );
}

function haystackOf(result: EngineResult): string {
  // 只用标题 + URL 判断相关性；snippet 里经常出现 "server/components" 这类
  // 偶然词，会把 React Router 之类的结果误判成 React Server Components。
  return normalizeTitle(`${result.title} ${result.url}`);
}

/** 去掉与查询没有任何词面交集的明显无关结果（例如 Bing 返回的无关推荐） */
export function filterIrrelevant(
  results: EngineResult[],
  query: string,
): { results: EngineResult[]; filtered: number } {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return { results, filtered: 0 };

  // 至少命中一半查询词才算相关，避免“React Router”这种只命中 React
  // 的结果混入“React Server Components”查询。
  const requiredMatches = Math.max(1, Math.ceil(tokens.length * 0.5));
  const kept = results.filter((result) => {
    const haystack = haystackOf(result);
    const matched = tokens.filter((token) => haystack.includes(token)).length;
    return matched >= requiredMatches;
  });

  return { results: kept, filtered: results.length - kept.length };
}

/**
 * 引擎整批结果的相关性门禁。
 * 单个结果无关可以丢掉；如果整批结果连查询词都覆盖不到（典型是 Bing
 * 对数据中心 IP 返回无关推荐），则整批丢弃，避免污染融合排序。
 */
export function assessEngineRelevance(
  results: EngineResult[],
  query: string,
  threshold: number,
): { keep: boolean; coverage: number; missing: string[] } {
  const tokens = queryTokens(query);
  if (results.length === 0 || tokens.length === 0) {
    return { keep: results.length > 0, coverage: 1, missing: [] };
  }

  const missing = tokens.filter((token) => {
    return !results.some((result) => haystackOf(result).includes(token));
  });
  const coverage = (tokens.length - missing.length) / tokens.length;

  return { keep: coverage >= threshold, coverage, missing };
}

function dedupeEngineResults(results: EngineResult[], limit: number): EngineResult[] {
  const seen = new Set<string>();
  const output: EngineResult[] = [];
  for (const item of results) {
    if (!item.title || !item.url) continue;
    const key = canonicalizeUrl(item.url);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    output.push({ ...item, snippet: item.snippet.trim() });
    if (output.length >= limit) break;
  }
  return output;
}

async function runOneEngine(engine: Engine, ctx: Parameters<Engine["search"]>[0]): Promise<EngineRunInternal> {
  const startedAt = Date.now();
  try {
    const rawResults = await engine.search(ctx);

    if (rawResults.length > 0) {
      const assessment = assessEngineRelevance(
        rawResults,
        ctx.query,
        getEnv().engineRelevanceThreshold,
      );
      if (!assessment.keep) {
        return {
          id: engine.id,
          name: engine.name,
          status: "error",
          count: 0,
          tookMs: Date.now() - startedAt,
          filtered: rawResults.length,
          error: `上游结果与查询相关性过低（词覆盖率 ${Math.round(assessment.coverage * 100)}%），已丢弃`,
          results: [],
        };
      }
    }

    const relevant = filterIrrelevant(rawResults, ctx.query);
    const results = dedupeEngineResults(relevant.results, ctx.limit);
    return {
      id: engine.id,
      name: engine.name,
      status: results.length > 0 ? "ok" : "empty",
      count: results.length,
      tookMs: Date.now() - startedAt,
      filtered: relevant.filtered > 0 ? relevant.filtered : undefined,
      results,
    };
  } catch (error) {
    const code = error instanceof EngineError ? error.code : "unknown";
    const status: EngineRunStatus =
      code === "timeout" ? "timeout" : code === "blocked" ? "blocked" : "error";
    return {
      id: engine.id,
      name: engine.name,
      status,
      count: 0,
      tookMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
      results: [],
    };
  }
}

function cacheKeyFor(options: {
  query: string;
  engineIds: string[];
  lang: string;
  safeSearch: SafeSearch;
  timeRange?: TimeRange;
  page: number;
  limit: number;
  summaries: boolean;
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        q: options.query,
        e: [...options.engineIds].sort(),
        l: options.lang,
        s: options.safeSearch,
        t: options.timeRange ?? null,
        p: options.page,
        n: options.limit,
        sm: options.summaries,
      }),
    )
    .digest("hex");
}

export async function runSearch(options: SearchOptions): Promise<SearchResponsePayload> {
  const env = getEnv();
  const query = options.query.trim().replace(/\s+/g, " ");
  if (!query) throw new SearchInputError("invalid_query", "查询词不能为空");
  if (query.length > MAX_QUERY_LENGTH) {
    throw new SearchInputError("invalid_query", `查询词过长（最多 ${MAX_QUERY_LENGTH} 字符）`);
  }

  const page = clamp(options.page ?? 1, 1, MAX_PAGE);
  const limit = clamp(options.limit ?? DEFAULT_RESULTS_PER_PAGE, 1, MAX_RESULTS_PER_PAGE);
  const lang = normalizeLang(options.lang, env.defaultLanguage);
  const safeSearch = normalizeSafeSearch(options.safeSearch);
  const timeRange = options.timeRange;
  const startedAt = Date.now();

  const settings = getEngineSettings();
  const requestedRaw = options.engines?.length ? options.engines : settings.enabled;
  const requestedIds =
    options.respectSettings === false
      ? requestedRaw
      : requestedRaw.filter((id) => settings.enabled.includes(id));
  const engines = resolveEngines(requestedIds);
  if (engines.length === 0) {
    throw new SearchInputError(
      "no_engines",
      "没有可用的搜索引擎：请求的引擎可能未包含在 SEARCH_ENGINES 中，或缺少对应环境变量",
    );
  }

  const engineIds = engines.map((engine) => engine.id);
  const cacheKey = cacheKeyFor({
    query,
    engineIds,
    lang,
    safeSearch,
    timeRange,
    page,
    limit,
    summaries: options.includeSummaries === true,
  });
  const ttl = env.cacheTtlSeconds;

  if (ttl > 0 && !options.noCache) {
    const cached = cacheGet<SearchResponsePayload>(cacheKey);
    if (cached) {
      return {
        ...cached,
        meta: {
          ...cached.meta,
          requestId: options.requestId,
          cached: true,
          timestamp: Date.now(),
        },
      };
    }
  }

  const fetchLimit = Math.min(MAX_RESULTS_PER_PAGE, Math.max(limit, 10));
  const ctx = {
    query,
    lang,
    safeSearch,
    timeRange,
    page,
    limit: fetchLimit,
    timeoutMs: env.engineTimeoutMs,
    signal: options.signal,
  } satisfies Parameters<Engine["search"]>[0];

  const runs = await Promise.all(engines.map((engine) => runOneEngine(engine, ctx)));

  const groups = runs
    .filter((run) => run.results.length > 0)
    .map((run) => ({ engine: run.id, results: run.results }));

  const fused = fuseResults(groups, { limit, query });
  const results = options.includeSummaries
    ? await enrichWithSummaries(fused, options.signal)
    : fused;
  const tookMs = Date.now() - startedAt;
  const failedEngines = runs
    .filter((run) => run.status === "timeout" || run.status === "blocked" || run.status === "error")
    .map((run) => run.id);

  const payload: SearchResponsePayload = {
    query,
    results,
    engines: runs.map(({ results: _results, ...run }) => run),
    meta: {
      requestId: options.requestId,
      tookMs,
      total: results.length,
      page,
      limit,
      cached: false,
      degraded: failedEngines.length > 0,
      failedEngines,
      enginesRequested: engineIds,
      timestamp: Date.now(),
      version: "1.0.0",
    },
  };

  if (ttl > 0) {
    cacheSet(cacheKey, payload, ttl);
  }

  return payload;
}
