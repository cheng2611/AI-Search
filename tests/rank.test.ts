import assert from "node:assert/strict";
import { test } from "node:test";
import { canonicalizeUrl, fuseResults, normalizeTitle } from "../src/lib/search/rank.ts";
import type { EngineResult } from "../src/lib/engines/types.ts";

test("canonicalizeUrl 去除跟踪参数、www、末尾斜杠与锚点", () => {
  assert.equal(
    canonicalizeUrl("https://www.example.com/a/b/?utm_source=x&utm_medium=y&id=3#section"),
    "example.com/a/b?id=3",
  );
  assert.equal(canonicalizeUrl("http://Example.COM/path/"), "example.com/path");
  assert.equal(canonicalizeUrl("https://example.com/"), "example.com");
  assert.equal(canonicalizeUrl("https://example.com/a?b=2&a=1"), "example.com/a?a=1&b=2");
  assert.equal(canonicalizeUrl("ftp://example.com/file"), null);
  assert.equal(canonicalizeUrl("javascript:alert(1)"), null);
  assert.equal(canonicalizeUrl("not a url"), null);
});

test("normalizeTitle 统一大小写、标点与空白", () => {
  assert.equal(normalizeTitle("  Hello,   World!! "), "hello world");
  assert.equal(normalizeTitle("Next.js — App Router"), "next js app router");
  assert.equal(normalizeTitle(""), "");
});

test("fuseResults 按 URL 去重并合并引擎", () => {
  const groups = [
    {
      engine: "bing",
      results: [
        { title: "Example A", url: "https://www.example.com/a?utm_source=bing", snippet: "short" },
        { title: "Example B", url: "https://example.com/b", snippet: "b" },
      ],
    },
    {
      engine: "duckduckgo",
      results: [
        {
          title: "Example A",
          url: "https://example.com/a",
          snippet: "a much longer snippet from ddg",
        },
      ],
    },
  ];

  const fused = fuseResults(groups, { limit: 10, query: "example" });

  assert.equal(fused.length, 2);
  const first = fused[0];
  assert.equal(first.url, "https://www.example.com/a?utm_source=bing");
  assert.deepEqual(first.engines.sort(), ["bing", "duckduckgo"]);
  assert.equal(first.snippet, "a much longer snippet from ddg");
});

test("fuseResults 依据 RRF 排序：多引擎命中优先", () => {
  const groups = [
    {
      engine: "bing",
      results: [
        { title: "Only Bing", url: "https://only-bing.example/1", snippet: "" },
        { title: "Shared", url: "https://shared.example/x", snippet: "" },
      ],
    },
    {
      engine: "mojeek",
      results: [
        { title: "Shared", url: "https://shared.example/x", snippet: "shared snippet" },
        { title: "Only Mojeek", url: "https://only-mojeek.example/2", snippet: "" },
      ],
    },
  ];

  const fused = fuseResults(groups, { limit: 10 });
  assert.equal(fused[0].url, "https://shared.example/x");
  assert.equal(fused[0].engines.length, 2);
  assert.ok(fused[0].score > fused[1].score);
});

test("fuseResults 限制返回数量并跳过非法 URL", () => {
  const results: EngineResult[] = [
    { title: "ok 1", url: "https://a.example/1", snippet: "" },
    { title: "bad", url: "javascript:void(0)", snippet: "" },
    { title: "ok 2", url: "https://a.example/2", snippet: "" },
    { title: "ok 3", url: "https://a.example/3", snippet: "" },
  ];

  const fused = fuseResults([{ engine: "bing", results }], { limit: 2 });
  assert.equal(fused.length, 2);
  assert.equal(fused[0].url, "https://a.example/1");
});

test("同一域名最多保留 2 条，保证结果多样性", () => {
  const sameDomain = Array.from({ length: 4 }, (_, index) => ({
    title: `Same ${index}`,
    url: `https://same.example/${index}`,
    snippet: "",
  }));
  const other = { title: "Other", url: "https://other.example/x", snippet: "" };

  const fused = fuseResults(
    [
      { engine: "bing", results: sameDomain },
      { engine: "mojeek", results: [other] },
    ],
    { limit: 5 },
  );

  assert.equal(fused.filter((item) => item.url.includes("same.example")).length, 2);
  assert.ok(fused.some((item) => item.url.includes("other.example")));
});
