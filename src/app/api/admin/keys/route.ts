import type { NextRequest } from "next/server";
import { adminGuard } from "@/lib/api/admin-guard";
import { jsonResponse } from "@/lib/http";
import { listApiKeys } from "@/lib/keys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await adminGuard(request);
  if (!guard.ok) return guard.response;

  const keys = await listApiKeys();

  return jsonResponse({
    keys,
    mode: "env",
    warning:
      "API Key 通过 API_KEYS 环境变量配置，修改后需要在 Vercel 重新部署（Redeploy）才会生效。本版本不支持在后台动态生成或吊销 Key。",
    meta: { requestId: guard.requestId, timestamp: Date.now() },
  });
}
