import assert from "node:assert/strict";
import { test } from "node:test";
import { toDshResult } from "../src/lib/format.ts";
import type { SearchResponsePayload } from "../src/lib/search/types.ts";

const payload: SearchResponsePayload = {
  query: "next.js",
  results: [
    {
      title: "App Router",
      url: "https://nextjs.org/docs/app",
      snippet: "The App Router uses React Server Components.",
      engines: ["bing"],
      score: 0.02,
      publishedAt: "2025-12-01T10:00:00.000Z",
      summary: "A longer page excerpt for the model to read.",
    },
  ],
  engines: [{ id: "bing", name: "Bing", status: "ok", count: 1, tookMs: 120 }],
  meta: {
    requestId: "req_test",
    tookMs: 640,
    total: 1,
    page: 1,
    limit: 10,
    cached: false,
    degraded: false,
    failedEngines: [],
    enginesRequested: ["bing"],
    timestamp: 1,
    version: "1.0.0",
  },
};

test("toDshResult 输出 DSH WebSearchResult 结构", () => {
  const result = toDshResult(payload);

  assert.equal(result.truncated, false);
  assert.equal(result.content, undefined);
  assert.equal(result.sources.length, 1);
  assert.deepEqual(result.sources[0], {
    url: "https://nextjs.org/docs/app",
    title: "App Router",
    snippet: "The App Router uses React Server Components.",
    summary: "A longer page excerpt for the model to read.",
    publishedAt: "2025-12-01T10:00:00.000Z",
  });
});

test("toDshResult 空结果仍返回合法结构", () => {
  const result = toDshResult({ ...payload, results: [] });
  assert.deepEqual(result, { sources: [], truncated: false });
});
