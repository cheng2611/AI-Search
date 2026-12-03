import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-API-Key, X-Request-Id",
  "Access-Control-Expose-Headers":
    "X-Request-Id, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After",
  "Access-Control-Max-Age": "86400",
};

export function jsonResponse(data: unknown, init?: ResponseInit): NextResponse {
  const headers = new Headers(init?.headers);
  if (!headers.has("content-type")) headers.set("content-type", "application/json; charset=utf-8");
  if (!headers.has("cache-control")) headers.set("cache-control", "no-store");
  return new NextResponse(JSON.stringify(data), { ...init, headers });
}

export interface ApiErrorBody {
  error: { code: string; message: string; [key: string]: unknown };
  meta: { timestamp: number; requestId?: string };
}

export function apiError(
  status: number,
  code: string,
  message: string,
  options: { requestId?: string; headers?: Record<string, string>; extra?: Record<string, unknown> } = {},
): NextResponse {
  const body: ApiErrorBody = {
    error: { code, message, ...(options.extra ?? {}) },
    meta: { timestamp: Date.now(), requestId: options.requestId },
  };
  return jsonResponse(body, { status, headers: options.headers });
}

export function preflight(): NextResponse {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export function applyCors(response: NextResponse): NextResponse {
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    response.headers.set(key, value);
  }
  return response;
}

export const MAX_JSON_BODY_BYTES = 64 * 1024;

const IPV4_PATTERN = /^(\d{1,3}\.){3}\d{1,3}$/;
const IPV6_PATTERN = /^[0-9a-fA-F:]+$/;

/** 只接受合法的 IPv4 / IPv6 字面量，避免任意字符串进入限流 key */
function normalizeIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (!value) return null;

  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    if (end > 1) value = value.slice(1, end);
  } else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(value)) {
    // IPv4:port
    value = value.slice(0, value.lastIndexOf(":"));
  }

  if (value.length === 0 || value.length > 45) return null;

  if (IPV4_PATTERN.test(value)) {
    const parts = value.split(".").map((part) => Number.parseInt(part, 10));
    if (parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)) return value;
    return null;
  }

  if (value.includes(":") && IPV6_PATTERN.test(value)) return value.toLowerCase();
  return null;
}

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    const normalized = normalizeIp(first);
    if (normalized) return normalized;
  }

  const realIp = normalizeIp(req.headers.get("x-real-ip"));
  if (realIp) return realIp;

  return "unknown";
}

export function getRequestId(req: NextRequest): string {
  const provided = req.headers.get("x-request-id")?.trim();
  if (provided && provided.length <= 64) return provided;
  return `req_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

export async function readJsonBody<T>(req: NextRequest): Promise<T | null> {
  try {
    const contentLength = Number.parseInt(req.headers.get("content-length") ?? "", 10);
    if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BODY_BYTES) return null;

    const text = await req.text();
    if (!text || text.length > MAX_JSON_BODY_BYTES) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/**
 * 管理端写操作的同源校验，配合 SameSite=Lax Cookie 防 CSRF。
 * 优先使用浏览器/平台设置的 Host（浏览器无法伪造），不信任可被代理透传的 X-Forwarded-Host。
 * 非浏览器客户端（无 Origin 头）不阻止，但管理端接口仍要求加密会话 Cookie。
 */
export function isSameOrigin(req: NextRequest): boolean {
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") return false;

  const origin = req.headers.get("origin");
  if (!origin) return true;

  try {
    const parsed = new URL(origin);
    const host = req.headers.get("host") ?? req.nextUrl.host;
    return parsed.host === host;
  } catch {
    return false;
  }
}

export function sameOriginError(requestId: string): NextResponse {
  return apiError(403, "forbidden_origin", "请求来源不合法（同源校验失败）", { requestId });
}

export function rateLimitHeaders(info: {
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSec?: number;
  degraded?: boolean;
}): Record<string, string> {
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(info.limit),
    "X-RateLimit-Remaining": String(info.remaining),
    "X-RateLimit-Reset": String(Math.ceil(info.resetAt / 1000)),
  };
  if (info.retryAfterSec && info.retryAfterSec > 0) {
    headers["Retry-After"] = String(info.retryAfterSec);
  }
  if (info.degraded) {
    headers["X-RateLimit-Degraded"] = "1";
  }
  return headers;
}
