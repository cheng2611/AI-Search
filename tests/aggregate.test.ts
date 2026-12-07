import assert from "node:assert/strict";
import { test } from "node:test";
import { filterIrrelevant } from "../src/lib/search/aggregate.ts";

test("过滤与查询没有任何词面交集的结果", () => {
  const results = [
    { title: "Fix Bluetooth in Windows", url: "https://support.example/bluetooth", snippet: "Windows Bluetooth" },
    { title: "Next.js App Router", url: "https://nextjs.org/docs/app", snippet: "App Router documentation" },
  ];

  const filtered = filterIrrelevant(results, "Next.js App Router");
  assert.equal(filtered.filtered, 1);
  assert.equal(filtered.results.length, 1);
  assert.equal(filtered.results[0].title, "Next.js App Router");
});

test("查询词为空时不过滤", () => {
  const results = [{ title: "Anything", url: "https://example.com", snippet: "" }];
  const filtered = filterIrrelevant(results, "  ");
  assert.equal(filtered.filtered, 0);
  assert.equal(filtered.results.length, 1);
});
