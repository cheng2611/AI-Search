import type { NextRequest } from "next/server";
import { apiError, getRequestId, isSameOrigin, jsonResponse, sameOriginError } from "@/lib/http";
import { clearSessionCookie } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const requestId = getRequestId(request);
  if (!isSameOrigin(request)) return sameOriginError(requestId);

  await clearSessionCookie();
  return jsonResponse({ ok: true }, { headers: { "X-Request-Id": requestId } });
}

export async function GET(request: NextRequest) {
  const requestId = getRequestId(request);
  // 状态变更只允许 POST；GET 不清理 Cookie，避免登出 CSRF（S3）
  return apiError(405, "method_not_allowed", "请使用 POST 退出登录", {
    requestId,
    headers: { Allow: "POST" },
  });
}
