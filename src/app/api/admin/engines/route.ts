import type { NextRequest } from "next/server";
import { adminGuard } from "@/lib/api/admin-guard";
import { listEngineMeta } from "@/lib/engines";
import { jsonResponse } from "@/lib/http";
import { getEngineSettings } from "@/lib/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await adminGuard(request);
  if (!guard.ok) return guard.response;

  const settings = getEngineSettings();

  return jsonResponse({
    engines: listEngineMeta(),
    enabled: settings.enabled,
    settings,
    mode: "env",
    warning:
      "引擎开关由 SEARCH_ENGINES 环境变量控制，修改后需要在 Vercel 重新部署（Redeploy）才会生效。",
    meta: { requestId: guard.requestId, timestamp: Date.now() },
  });
}
