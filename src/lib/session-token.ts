import { aesDecrypt, aesEncrypt } from "./crypto";
import { getEnv, requireSessionSecret } from "./env";

/**
 * 会话 token 的纯逻辑（不依赖 next/headers），便于单元测试。
 * Cookie 的读写见 session.ts。
 */

export interface AdminSession {
  sub: "admin";
  iat: number;
  exp: number;
  v: 1;
}

export function createSessionToken(now: number = Date.now()): string {
  const hours = getEnv().adminSessionHours;
  const payload: AdminSession = {
    sub: "admin",
    iat: now,
    exp: now + hours * 60 * 60 * 1000,
    v: 1,
  };
  return aesEncrypt(JSON.stringify(payload), requireSessionSecret());
}

export function verifySessionToken(
  token: string | null | undefined,
  now: number = Date.now(),
): AdminSession | null {
  if (!token) return null;
  const secret = getEnv().sessionSecret;
  if (!secret) return null;
  const plaintext = aesDecrypt(token, secret);
  if (!plaintext) return null;

  try {
    const parsed = JSON.parse(plaintext) as Partial<AdminSession>;
    if (parsed.sub !== "admin" || parsed.v !== 1) return null;
    if (typeof parsed.iat !== "number" || typeof parsed.exp !== "number") return null;

    // 拒绝未来签发时间（允许 60s 时钟偏差）与超过配置有效期的 token
    if (parsed.iat > now + 60_000) return null;
    const maxLifetime = getEnv().adminSessionHours * 60 * 60 * 1000;
    if (parsed.exp - parsed.iat > maxLifetime + 60_000) return null;
    if (parsed.exp <= now) return null;

    return parsed as AdminSession;
  } catch {
    return null;
  }
}
