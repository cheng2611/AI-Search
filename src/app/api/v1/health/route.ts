import { APP_VERSION } from "@/lib/constants";
import { applyCors, jsonResponse, preflight } from "@/lib/http";
import { listEngineMeta } from "@/lib/engines";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return preflight();
}

export function GET() {
  const engines = listEngineMeta().filter((engine) => engine.available).length;

  return applyCors(
    jsonResponse(
      {
        status: "ok",
        version: APP_VERSION,
        engines,
        timestamp: Date.now(),
      },
      { headers: { "cache-control": "no-store" } },
    ),
  );
}
