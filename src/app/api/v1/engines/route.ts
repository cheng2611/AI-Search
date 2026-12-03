import type { NextRequest } from "next/server";
import { apiError, applyCors, getRequestId, jsonResponse, preflight } from "@/lib/http";
import { authenticateApiKey, extractApiKey } from "@/lib/keys";
import { listEngineMeta } from "@/lib/engines";
import { getEngineSettings } from "@/lib/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return preflight();
}

export async function GET(request: NextRequest) {
  const requestId = getRequestId(request);
  const auth = await authenticateApiKey(extractApiKey(request));
  if (!auth.ok) {
    return applyCors(
      apiError(401, "unauthorized", "API Key 无效或缺失", {
        requestId,
        headers: { "WWW-Authenticate": 'Bearer realm="ai-search"' },
      }),
    );
  }

  const settings = getEngineSettings();
  const engines = listEngineMeta().map((engine) => ({
    ...engine,
    enabled: settings.enabled.includes(engine.id),
  }));

  return applyCors(
    jsonResponse({
      engines,
      enabled: settings.enabled,
      meta: { requestId, timestamp: Date.now() },
    }),
  );
}
