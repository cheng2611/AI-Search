import { cookies } from "next/headers";
import { SESSION_COOKIE } from "./constants";
import { getEnv } from "./env";
import { createSessionToken, verifySessionToken, type AdminSession } from "./session-token";

export { createSessionToken, verifySessionToken };
export type { AdminSession };

/** 在 Server Component / Route Handler 中读取当前管理员会话 */
export async function getAdminSession(): Promise<AdminSession | null> {
  const jar = await cookies();
  return verifySessionToken(jar.get(SESSION_COOKIE)?.value);
}

export function sessionCookieOptions(): {
  httpOnly: boolean;
  secure: boolean;
  sameSite: "lax";
  path: string;
  maxAge: number;
} {
  return {
    httpOnly: true,
    secure: getEnv().isProd,
    sameSite: "lax",
    path: "/",
    maxAge: getEnv().adminSessionHours * 60 * 60,
  };
}

export async function setSessionCookie(token: string): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, sessionCookieOptions());
}

export async function clearSessionCookie(): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, "", { ...sessionCookieOptions(), maxAge: 0 });
}
