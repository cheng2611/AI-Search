import { APP_VERSION } from "@/lib/constants";
import { getEnv, isAdminConfigured } from "@/lib/env";
import { listEngineMeta } from "@/lib/engines";
import { jsonResponse } from "@/lib/http";
import { getEngineSettings } from "@/lib/settings";
import { getAdminSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const env = getEnv();
  const session = await getAdminSession();

  if (!session) {
    return jsonResponse(
      {
        authenticated: false,
        adminConfigured: isAdminConfigured(),
        siteName: env.siteName,
        version: APP_VERSION,
      },
      { headers: { "cache-control": "no-store" } },
    );
  }

  const settings = getEngineSettings();

  return jsonResponse(
    {
      authenticated: true,
      adminConfigured: isAdminConfigured(),
      siteName: env.siteName,
      version: APP_VERSION,
      session: { issuedAt: session.iat, expiresAt: session.exp },
      engines: listEngineMeta(),
      enabledEngines: settings.enabled,
      settingsSource: "env",
      rateLimitPerMinute: env.rateLimitPerMinute,
      apiKeyCount: env.apiKeys.length,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
