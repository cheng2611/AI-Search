import type { NextRequest } from "next/server";
import { adminGuard } from "@/lib/api/admin-guard";
import { getClientIp, getRequestId, apiError, jsonResponse, readJsonBody } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { runSearch, SearchInputError } from "@/lib/search/aggregate";
import type { SafeSearch } from "@/lib/engines/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** 后台调试：用指定引擎跑一次搜索，验证引擎连通性 */
export async function POST(request: NextRequest) {
  const guard = await adminGuard(request, { mutation: true });
  if (!guard.ok) return guard.response;

  const limit = await rateLimit(`admin-test:${getClientIp(request)}`, 20, 60);
  if (!limit.allowed) {
    return apiError(429, "rate_limited", "调试搜索过于频繁，请稍后再试", {
      requestId: guard.requestId,
      headers: { "Retry-After": String(limit.retryAfterSec) },
    });
  }

  const body = await readJsonBody<{ query?: unknown; engines?: unknown }>(request);
  const query = typeof body?.query === "string" ? body.query : "";
  const engines = Array.isArray(body?.engines)
    ? body.engines.filter((item): item is string => typeof item === "string")
    : undefined;

  try {
    const payload = await runSearch({
      query,
      engines,
      limit: 10,
      page: 1,
      requestId: getRequestId(request),
      noCache: true,
      respectSettings: false,
      signal: request.signal,
    });
    return jsonResponse(payload, { headers: { "X-Request-Id": guard.requestId } });
  } catch (error) {
    if (error instanceof SearchInputError) {
      return apiError(400, error.code, error.message, { requestId: guard.requestId });
    }
    console.error("[admin/test] 搜索失败", error);
    return apiError(500, "internal_error", "测试搜索失败", { requestId: guard.requestId });
  }
}
