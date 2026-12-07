import assert from "node:assert/strict";
import { test } from "node:test";
import { assessEngineRelevance, filterIrrelevant } from "../src/lib/search/aggregate.ts";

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

test("整批结果与查询完全无关时丢弃整个引擎", () => {
  const dirty = Array.from({ length: 5 }, (_, index) => ({
    title: `Fix Bluetooth problem ${index}`,
    url: `https://support.example/bluetooth-${index}`,
    snippet: "Windows Bluetooth troubleshooting",
  }));

  const assessment = assessEngineRelevance(dirty, "Next.js App Router", 0.8);
  assert.equal(assessment.keep, false);
  assert.equal(assessment.coverage, 0);
  assert.deepEqual(assessment.missing.sort(), ["app", "js", "next", "router"].sort());
});

test("整批结果覆盖查询词时保留", () => {
  const valid = [
    { title: "Next.js App Router", url: "https://nextjs.org/docs/app", snippet: "App Router docs" },
    { title: "App Router vs Pages Router", url: "https://example.com/router", snippet: "Next.js routing" },
  ];

  const assessment = assessEngineRelevance(valid, "Next.js App Router", 0.8);
  assert.equal(assessment.keep, true);
  assert.equal(assessment.coverage, 1);
  assert.deepEqual(assessment.missing, []);
});

test("缺少查询中的关键技术词时丢弃整批泛化结果", () => {
  const generic = Array.from({ length: 5 }, (_, index) => ({
    title: `Python 基础教程 ${index}`,
    url: `https://example.com/python-${index}`,
    snippet: "Python 入门教程",
  }));

  const assessment = assessEngineRelevance(generic, "python asyncio 教程", 0.8);
  assert.equal(assessment.keep, false);
  assert.ok(assessment.coverage < 0.8);
  assert.deepEqual(assessment.missing, ["asyncio"]);
});

test("只命中一个词的结果不够相关（React Router vs React Server Components）", () => {
  const results = [
    { title: "How to push to History in React Router v4?", url: "https://stackoverflow.com/q/1", snippet: "React Router history" },
    { title: "React Server Components guide", url: "https://example.com/rsc", snippet: "Server Components and streaming" },
  ];

  const filtered = filterIrrelevant(results, "React Server Components");
  assert.equal(filtered.filtered, 1);
  assert.equal(filtered.results.length, 1);
  assert.equal(filtered.results[0].title, "React Server Components guide");
});

test("snippet 里的偶然词不能救活标题不相关的结果", () => {
  const results = [
    {
      title: "How to push to History in React Router v4?",
      url: "https://stackoverflow.com/questions/42701129",
      snippet: "In the current version I can accept a server response and components...",
    },
    {
      title: "React Server Components guide",
      url: "https://example.com/rsc",
      snippet: "Server Components and streaming",
    },
  ];

  const filtered = filterIrrelevant(results, "React Server Components");
  assert.equal(filtered.filtered, 1);
  assert.equal(filtered.results.length, 1);
  assert.equal(filtered.results[0].title, "React Server Components guide");
});
