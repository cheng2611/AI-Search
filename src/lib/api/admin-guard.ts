import type { NextRequest, NextResponse } from "next/server";
import { apiError, getRequestId, isSameOrigin, sameOriginError } from "../http";
import { getAdminSession, type AdminSession } from "../session";

export type AdminGuard =
  | { ok: true; session: AdminSession; requestId: string }
  | { ok: false; response: NextResponse };

/** 管理端接口统一鉴权：加密会话 Cookie + 写操作同源校验 */
export async function adminGuard(req: NextRequest, options: { mutation?: boolean } = {}): Promise<AdminGuard> {
  const requestId = getRequestId(req);
  const session = await getAdminSession();

  if (!session) {
    return {
      ok: false,
      response: apiError(401, "unauthorized", "管理员会话无效或已过期，请重新登录", { requestId }),
    };
  }

  if (options.mutation && !isSameOrigin(req)) {
    return { ok: false, response: sameOriginError(requestId) };
  }

  return { ok: true, session, requestId };
}
