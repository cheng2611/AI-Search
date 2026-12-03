import type { NextRequest } from "next/server";
import { getEnv, isAdminConfigured } from "@/lib/env";
import { safeEqual, sha256Hex, verifyPasswordHash } from "@/lib/crypto";
import {
  apiError,
  getClientIp,
  getRequestId,
  isSameOrigin,
  jsonResponse,
  readJsonBody,
  sameOriginError,
} from "@/lib/http";
import { rateLimit, resetRateLimit } from "@/lib/rate-limit";
import { createSessionToken, setSessionCookie } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ATTEMPTS = 5;
const WINDOW_SECONDS = 15 * 60;

export async function POST(request: NextRequest) {
  const requestId = getRequestId(request);

  if (!isSameOrigin(request)) {
    return sameOriginError(requestId);
  }

  const ip = getClientIp(request);

  // 实例级总闸：单实例最多 100 次/15 分钟，避免被无限爆破
  const instanceLimit = rateLimit("login:instance", 100, WINDOW_SECONDS);
  if (!instanceLimit.allowed) {
    return apiError(429, "too_many_attempts", "登录尝试过多，请 15 分钟后再试", {
      requestId,
      headers: { "Retry-After": String(instanceLimit.retryAfterSec) },
    });
  }

  // 每 IP 5 次/15 分钟
  const ipLimit = rateLimit(`login:${ip}`, MAX_ATTEMPTS, WINDOW_SECONDS);
  if (!ipLimit.allowed) {
    return apiError(429, "too_many_attempts", "该 IP 登录尝试过多，请 15 分钟后再试", {
      requestId,
      headers: { "Retry-After": String(ipLimit.retryAfterSec) },
    });
  }

  if (!isAdminConfigured()) {
    return apiError(
      503,
      "admin_not_configured",
      "管理员密码未配置：请设置 ADMIN_PASSWORD_HASH（推荐，npm run hash-password 生成）或 ADMIN_PASSWORD 环境变量",
      { requestId },
    );
  }

  const body = await readJsonBody<{ p?: unknown; digest?: unknown }>(request);
  const rawDigest =
    typeof body?.p === "string" ? body.p : typeof body?.digest === "string" ? body.digest : "";
  const digest = rawDigest.trim().toLowerCase();

  if (!/^[a-f0-9]{64}$/.test(digest)) {
    return apiError(400, "invalid_request", "缺少密码摘要（浏览器端 SHA-256 后的 64 位十六进制）", {
      requestId,
    });
  }

  const env = getEnv();
  const valid = env.adminPasswordHash
    ? verifyPasswordHash(digest, env.adminPasswordHash)
    : safeEqual(digest, sha256Hex(env.adminPassword ?? ""));

  if (!valid) {
    // 固定延迟，削弱暴力破解的时序与速率优势
    await new Promise((resolve) => setTimeout(resolve, 350));
    return apiError(401, "invalid_credentials", "密码错误", { requestId });
  }

  // 成功登录不消耗该 IP 的配额
  resetRateLimit(`login:${ip}`);

  let token: string;
  try {
    token = createSessionToken();
  } catch (error) {
    return apiError(
      503,
      "session_not_configured",
      error instanceof Error
        ? error.message
        : "会话密钥未配置：请设置 SESSION_SECRET（至少 16 字符）",
      { requestId },
    );
  }

  await setSessionCookie(token);
  return jsonResponse(
    {
      ok: true,
      expiresAt: Date.now() + env.adminSessionHours * 60 * 60 * 1000,
      sessionHours: env.adminSessionHours,
    },
    { headers: { "X-Request-Id": requestId } },
  );
}
