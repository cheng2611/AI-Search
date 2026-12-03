import { NextResponse, type NextRequest } from "next/server";
import { apiError, applyCors, getClientIp, getRequestId, jsonResponse, MAX_JSON_BODY_BYTES, preflight, rateLimitHeaders } from "../http";
import { toDshResult, toMarkdown, toPlainText } from "../format";
import { getEnv } from "../env";
import { authenticateApiKey, extractApiKey } from "../keys";
import { rateLimit } from "../rate-limit";
import { runSearch, SearchInputError } from "../search/aggregate";
import { getAdminSession } from "../session";
import type { SafeSearch, TimeRange } from "../engines/types";
import { listEngineMeta } from "../engines";

type OutputFormat = "json" | "markdown" | "text" | "dsh";

interface ParsedSearchInput {
  query: string;
  limit?: number;
  page?: number;
  engines?: string[];
  lang?: string;
  safeSearch?: SafeSearch;
  timeRange?: TimeRange;
  format: OutputFormat;
  noCache: boolean;
}

type RawInput = Record<string, unknown>;

function firstValue(value: unknown): unknown {
  if (Array.isArray(value)) return value[0];
  return value;
}

function parseEngines(value: unknown): string[] | undefined {
  const raw = firstValue(value);
  if (typeof raw !== "string") return undefined;
  const items = raw
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (items.length === 0) return undefined;
  if (items.includes("all")) {
    return listEngineMeta()
      .filter((engine) => engine.available)
      .map((engine) => engine.id);
  }
  return items;
}

function parseInteger(value: unknown): number | undefined {
  const raw = firstValue(value);
  if (raw === undefined || raw === null || raw === "") return undefined;
  const parsed = Number.parseInt(String(raw), 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseSafeSearch(value: unknown): SafeSearch | undefined {
  const raw = firstValue(value);
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (typeof raw === "string") {
    const normalized = raw.toLowerCase();
    if (normalized === "off" || normalized === "none") return 0;
    if (normalized === "moderate" || normalized === "medium") return 1;
    if (normalized === "strict" || normalized === "on") return 2;
  }
  const parsed = Number.parseInt(String(raw), 10);
  if (parsed === 0 || parsed === 1 || parsed === 2) return parsed;
  return undefined;
}

function parseTimeRange(value: unknown): TimeRange | undefined {
  const raw = firstValue(value);
  if (typeof raw !== "string") return undefined;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "day" || normalized === "week" || normalized === "month" || normalized === "year") {
    return normalized;
  }
  return undefined;
}

function parseFormat(value: unknown): OutputFormat {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (raw === "md" || raw === "markdown") return "markdown";
  if (raw === "text" || raw === "txt" || raw === "plain") return "text";
  if (raw === "dsh" || raw === "provider" || raw === "websearch") return "dsh";
  return "json";
}

function parseBoolean(value: unknown): boolean {
  const raw = firstValue(value);
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "string") return ["1", "true", "yes", "on"].includes(raw.toLowerCase());
  return false;
}

function parseInput(raw: RawInput): ParsedSearchInput {
  const queryValue = raw.q ?? raw.query;
  const query = typeof queryValue === "string" ? queryValue : "";

  return {
    query,
    limit: parseInteger(raw.limit ?? raw.num),
    page: parseInteger(raw.page ?? raw.pageno),
    engines: parseEngines(raw.engines ?? raw.engine),
    lang: typeof firstValue(raw.lang ?? raw.language) === "string" ? String(firstValue(raw.lang ?? raw.language)) : undefined,
    safeSearch: parseSafeSearch(raw.safesearch ?? raw.safe_search),
    timeRange: parseTimeRange(raw.time_range ?? raw.timeRange ?? raw.freshness),
    format: parseFormat(firstValue(raw.format)),
    noCache: parseBoolean(raw.no_cache ?? raw.noCache),
  };
}

async function readInput(req: NextRequest): Promise<ParsedSearchInput> {
  const url = new URL(req.url);
  const queryInput: RawInput = {};
  url.searchParams.forEach((value, key) => {
    queryInput[key] = value;
  });

  if (req.method === "POST") {
    const contentLength = Number.parseInt(req.headers.get("content-length") ?? "", 10);
    if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BODY_BYTES) {
      throw new SearchInputError("payload_too_large", "请求体过大（最大 64KB）");
    }

    const text = await req.text().catch(() => "");
    if (text.length > MAX_JSON_BODY_BYTES) {
      throw new SearchInputError("payload_too_large", "请求体过大（最大 64KB）");
    }
    if (text.trim()) {
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        throw new SearchInputError("invalid_request", "请求体不是合法 JSON");
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new SearchInputError("invalid_request", "请求体必须是 JSON 对象");
      }
      return parseInput({ ...queryInput, ...(body as RawInput) });
    }
  }

  return parseInput(queryInput);
}

interface ExecuteOptions {
  requestId: string;
  extraHeaders: Record<string, string>;
  signal?: AbortSignal;
}

async function executeSearch(req: NextRequest, options: ExecuteOptions): Promise<NextResponse> {
  let input: ParsedSearchInput;
  try {
    input = await readInput(req);
  } catch (error) {
    if (error instanceof SearchInputError) {
      const status = error.code === "payload_too_large" ? 413 : 400;
      return applyCors(apiError(status, error.code, error.message, { requestId: options.requestId }));
    }
    return applyCors(apiError(400, "invalid_request", "无法解析请求参数", { requestId: options.requestId }));
  }

  try {
    const payload = await runSearch({
      query: input.query,
      engines: input.engines,
      lang: input.lang,
      safeSearch: input.safeSearch,
      timeRange: input.timeRange,
      page: input.page,
      limit: input.limit,
      noCache: input.noCache,
      includeSummaries: input.format === "dsh",
      requestId: options.requestId,
      signal: options.signal,
    });

    const headers: Record<string, string> = {
      ...options.extraHeaders,
      "X-Request-Id": options.requestId,
    };

    if (input.format === "dsh") {
      const response = jsonResponse(toDshResult(payload), {
        headers: {
          ...headers,
          "X-Request-Id": options.requestId,
        },
      });
      return applyCors(response);
    }

    if (input.format === "markdown") {
      const response = new NextResponse(toMarkdown(payload), {
        status: 200,
        headers: {
          ...headers,
          "content-type": "text/markdown; charset=utf-8",
          "cache-control": "no-store",
        },
      });
      return applyCors(response);
    }

    if (input.format === "text") {
      const response = new NextResponse(toPlainText(payload), {
        status: 200,
        headers: {
          ...headers,
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store",
        },
      });
      return applyCors(response);
    }

    const response = jsonResponse(payload, { status: 200, headers });
    return applyCors(response);
  } catch (error) {
    if (error instanceof SearchInputError) {
      const status = error.code === "payload_too_large" ? 413 : 400;
      return applyCors(
        apiError(status, error.code, error.message, {
          requestId: options.requestId,
          headers: options.extraHeaders,
        }),
      );
    }
    console.error("[search] 未处理异常", error);
    return applyCors(
      apiError(500, "internal_error", "搜索服务暂时不可用，请稍后重试", {
        requestId: options.requestId,
      }),
    );
  }
}

/** Agent 接口：API Key 鉴权 + 每 Key 限流 */
export async function handleAgentSearch(req: NextRequest): Promise<NextResponse> {
  if (req.method === "OPTIONS") return preflight();

  const requestId = getRequestId(req);

  // 前置进程内限流：未鉴权请求（含伪造 Key）不触发外部调用，避免配额放大
  const ip = getClientIp(req);
  const preAuth = rateLimit(`api-auth:${ip}`, 120, 60);
  if (!preAuth.allowed) {
    return applyCors(
      apiError(429, "rate_limited", "请求过于频繁，请稍后重试", {
        requestId,
        headers: rateLimitHeaders(preAuth),
      }),
    );
  }

  const auth = await authenticateApiKey(extractApiKey(req));

  if (!auth.ok) {
    const messages: Record<string, string> = {
      missing: "缺少 API Key：请通过 X-API-Key 或 Authorization: Bearer <key> 传递",
      invalid: "API Key 无效",
      expired: "API Key 已过期",
      disabled: "API Key 已被禁用",
    };
    return applyCors(
      apiError(401, "unauthorized", messages[auth.reason] ?? "未授权", {
        requestId,
        headers: { "WWW-Authenticate": 'Bearer realm="ai-search", header="X-API-Key"' },
      }),
    );
  }

  const env = getEnv();
  const limit = rateLimit(`key:${auth.keyId}`, env.rateLimitPerMinute, 60);
  const headers = rateLimitHeaders(limit);

  if (!limit.allowed) {
    return applyCors(
      apiError(429, "rate_limited", `请求过于频繁：每个 Key 每分钟最多 ${env.rateLimitPerMinute} 次`, {
        requestId,
        headers,
      }),
    );
  }

  return executeSearch(req, {
    requestId,
    extraHeaders: headers,
    signal: req.signal,
  });
}

/** 网页端搜索：管理员会话鉴权 + 按 IP 限流 */
export async function handleWebSearch(req: NextRequest): Promise<NextResponse> {
  if (req.method === "OPTIONS") return preflight();

  const requestId = getRequestId(req);
  const session = await getAdminSession();
  if (!session) {
    return applyCors(apiError(401, "unauthorized", "请先登录管理后台", { requestId }));
  }

  const limit = rateLimit(`web:${getClientIp(req)}`, 60, 60);
  if (!limit.allowed) {
    return applyCors(
      apiError(429, "rate_limited", "搜索过于频繁，请稍后再试", {
        requestId,
        headers: rateLimitHeaders(limit),
      }),
    );
  }

  return executeSearch(req, {
    requestId,
    extraHeaders: rateLimitHeaders(limit),
    signal: req.signal,
  });
}
