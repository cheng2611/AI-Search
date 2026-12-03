import type { NextRequest } from "next/server";
import { handleAgentSearch } from "@/lib/api/search-handler";
import { preflight } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export function OPTIONS() {
  return preflight();
}

export function GET(request: NextRequest) {
  return handleAgentSearch(request);
}

export function POST(request: NextRequest) {
  return handleAgentSearch(request);
}
