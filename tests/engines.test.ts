import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSogouHtml } from "../src/lib/engines/sogou.ts";
import { parse360Html } from "../src/lib/engines/so360.ts";
import { parseBaiduHtml } from "../src/lib/engines/baidu.ts";
import { parseHtmlResults } from "../src/lib/engines/parse.ts";
import {
  cleanText,
  decodeEntities,
  stripTags,
  toAbsoluteUrl,
  unwrapRedirect,
} from "../src/lib/engines/parse.ts";

test("decodeEntities 支持命名与数字实体", () => {
  assert.equal(decodeEntities("a &amp; b &lt;c&gt; &quot;d&quot; &#39;e&#39;"), `a & b <c> "d" 'e'`);
  assert.equal(decodeEntities("&#x4E2D;&#25991;"), "中文");
  assert.equal(decodeEntities("&unknown; &amp"), "&unknown; &amp");
  assert.equal(decodeEntities(""), "");
});

test("stripTags 去除标签并保留文本", () => {
  assert.equal(stripTags("<p>Hello <strong>World</strong></p>"), "Hello World");
  assert.equal(stripTags("&lt;not a tag&gt;"), "<not a tag>");
  assert.equal(stripTags("  a\n b\t c  "), "a b c");
  assert.equal(stripTags(""), "");
});

test("toAbsoluteUrl 仅接受 http(s) 且解析相对路径", () => {
  assert.equal(toAbsoluteUrl("/docs", "https://example.com"), "https://example.com/docs");
  assert.equal(toAbsoluteUrl("//cdn.example.com/a", "https://example.com"), "https://cdn.example.com/a");
  assert.equal(toAbsoluteUrl("javascript:alert(1)", "https://example.com"), null);
  assert.equal(toAbsoluteUrl("#anchor", "https://example.com"), null);
  assert.equal(toAbsoluteUrl(undefined, "https://example.com"), null);
});

test("unwrapRedirect 解开 DuckDuckGo 跳转链接", () => {
  const wrapped =
    "//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Farticle%3Fid%3D1&rut=abc";
  assert.equal(
    unwrapRedirect(wrapped, "https://duckduckgo.com", ["duckduckgo.com"]),
    "https://example.com/article?id=1",
  );
  assert.equal(
    unwrapRedirect("https://example.com/direct", "https://duckduckgo.com", ["duckduckgo.com"]),
    "https://example.com/direct",
  );
});

test("cleanText 折叠空白", () => {
  assert.equal(cleanText("  a \n\t b  "), "a b");
});

test("parseSogouHtml 解析搜狗结果", () => {
  const html = `
    <div class="vrwrap">
      <h3><a href="https://example.com/nextjs">Next.js App Router Guide</a></h3>
      <div class="base-ellipsis">Learn App Router layouts and routing.</div>
    </div>
    <div class="vrwrap">
      <h3><a href="https://example.com/second">Second result</a></h3>
      <div class="base-ellipsis">Second snippet</div>
    </div>`;

  const results = parseSogouHtml(html, 10);
  assert.equal(results.length, 2);
  assert.equal(results[0].title, "Next.js App Router Guide");
  assert.equal(results[0].url, "https://example.com/nextjs");
  assert.equal(results[0].snippet, "Learn App Router layouts and routing.");
});

test("parse360Html 解析 360 跳转链接", () => {
  const html = `
    <div class="res-list">
      <div class="res-title"><a href="https://m.so.com/jump?u=https%3A%2F%2Fexample.com%2Fnext&m=1">Next.js 教程</a></div>
      <div class="summary">App Router 使用说明</div>
    </div>
    <div class="res-list">
      <div class="res-title"><a href="https://example.com/direct">Direct result</a></div>
      <div class="summary">Direct snippet</div>
    </div>`;

  const results = parse360Html(html, 10);
  assert.equal(results.length, 2);
  assert.equal(results[0].title, "Next.js 教程");
  assert.equal(results[0].url, "https://example.com/next");
  assert.equal(results[0].snippet, "App Router 使用说明");
  assert.equal(results[1].url, "https://example.com/direct");
});

test("parseBaiduHtml 优先使用 data-landurl", () => {
  const html = `
    <div class="result">
      <h3><a href="https://www.baidu.com/link?url=encrypted" data-landurl="https://example.com/baidu">百度结果</a></h3>
      <div class="c-abstract">百度摘要</div>
    </div>`;

  const results = parseBaiduHtml(html, 10);
  assert.equal(results.length, 1);
  assert.equal(results[0].title, "百度结果");
  assert.equal(results[0].url, "https://example.com/baidu");
  assert.equal(results[0].snippet, "百度摘要");
});

test("parseHtmlResults 通用解析", () => {
  const html = `
    <div class="g">
      <a href="https://example.com/google"><h3>Example Result</h3></a>
      <div class="VwiC3b">Google style snippet</div>
    </div>`;

  const results = parseHtmlResults(
    html,
    {
      item: "div.g",
      title: "h3",
      link: "a[href]",
      snippet: ["div.VwiC3b"],
      baseUrl: "https://www.google.com",
    },
    10,
  );

  assert.equal(results.length, 1);
  assert.equal(results[0].title, "Example Result");
  assert.equal(results[0].url, "https://example.com/google");
  assert.equal(results[0].snippet, "Google style snippet");
});
