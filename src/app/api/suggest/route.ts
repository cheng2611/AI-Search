import type { NextRequest } from "next/server";
import { apiError, applyCors, jsonResponse, preflight } from "@/lib/http";
import { getAdminSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface DdgSuggestion {
  phrase?: string;
}

export function OPTIONS() {
  return preflight();
}

/** 网页端搜索联想词（DuckDuckGo autocomplete），失败时静默返回空数组 */
export async function GET(request: NextRequest) {
  const session = await getAdminSession();
  if (!session) return apiError(401, "unauthorized", "请先登录");

  const query = request.nextUrl.searchParams.get("q")?.trim();
  if (!query) return applyCors(jsonResponse({ suggestions: [] }));

  try {
    const response = await fetch(
      `https://duckduckgo.com/ac/?q=${encodeURIComponent(query)}&type=list`,
      {
        headers: {
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36",
          accept: "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(2500),
      },
    );

    if (!response.ok) return applyCors(jsonResponse({ suggestions: [] }));

    const payload = (await response.json()) as DdgSuggestion[] | { suggestions?: string[] };
    const suggestions = Array.isArray(payload)
      ? payload.map((item) => item.phrase).filter((item): item is string => Boolean(item))
      : (payload.suggestions ?? []);

    return applyCors(jsonResponse({ suggestions: suggestions.slice(0, 8) }));
  } catch {
    return applyCors(jsonResponse({ suggestions: [] }));
  }
}
