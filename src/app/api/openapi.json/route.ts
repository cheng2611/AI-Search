import type { NextRequest } from "next/server";
import { buildOpenApiSpec } from "@/lib/openapi";
import { jsonResponse } from "@/lib/http";

export const runtime = "nodejs";

export function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  return jsonResponse(buildOpenApiSpec(origin), {
    headers: {
      "cache-control": "public, max-age=3600",
      "access-control-allow-origin": "*",
    },
  });
}
