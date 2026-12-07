import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBingRss } from "../src/lib/engines/bing.ts";
import { parseSogouHtml } from "../src/lib/engines/sogou.ts";
import { parse360Html } from "../src/lib/engines/so360.ts";
import { parseBaiduHtml } from "../src/lib/engines/baidu.ts";
import { parseYandexHtml } from "../src/lib/engines/yandex.ts";
import { parseHtmlResults } from "../src/lib/engines/parse.ts";
import {
  cleanText,
  decodeEntities,
  stripTags,
  toAbsoluteUrl,
  unwrapRedirect,
} from "../src/lib/engines/parse.ts";

const BING_RSS = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0">
  <channel>
    <title>Bing: next.js</title>
    <item>
      <title><![CDATA[Next.js App Router]]></title>
      <link>https://nextjs.org/docs/app</link>
      <description>&lt;p&gt;The App Router uses &lt;b&gt;React Server Components&lt;/b&gt; &amp; more.&lt;/p&gt;</description>
      <pubDate>Mon, 01 Dec 2025 10:00:00 GMT</pubDate>
    </item>
    <item>
      <title>Second &amp; Third</title>
      <link>https://example.com/second</link>
      <description>plain description</description>
    </item>
    <item>
      <title>Duplicate</title>
      <link>https://nextjs.org/docs/app</link>
      <description>dup</description>
    </item>
  </channel>
</rss>`;

test("parseBingRss 解析标题/链接/摘要/时间并去重", () => {
  const results = parseBingRss(BING_RSS, 10);

  assert.equal(results.length, 2);
  assert.equal(results[0].title, "Next.js App Router");
  assert.equal(results[0].url, "https://nextjs.org/docs/app");
  assert.equal(results[0].snippet, "The App Router uses React Server Components & more.");
  assert.equal(results[0].publishedAt, "2025-12-01T10:00:00.000Z");

  assert.equal(results[1].title, "Second & Third");
  assert.equal(results[1].snippet, "plain description");
  assert.equal(results[1].publishedAt, undefined);
});

test("parseBingRss 遵守 limit 且容忍空内容", () => {
  assert.equal(parseBingRss(BING_RSS, 1).length, 1);
  assert.deepEqual(parseBingRss("<rss></rss>", 10), []);
  assert.deepEqual(parseBingRss("not xml", 10), []);
});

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

  assert.equal(
    unwrapRedirect("//duckduckgo.com/l/?rut=abc", "https://duckduckgo.com", ["duckduckgo.com"]),
    null,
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

test("parseHtmlResults 通用解析 Google 风格结构", () => {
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

test("parseYandexHtml 解析 Yandex 结果", () => {
  const html = `
    <li class="serp-item">
      <a class="OrganicTitle-Link" href="https://example.com/yandex">Yandex result</a>
      <div class="OrganicTextContentSpan">Yandex snippet</div>
    </li>
    <li class="serp-item">
      <a class="OrganicTitle-Link" href="https://yandex.com/clck/jsredir?foo=bar">Yandex redirect</a>
      <div class="OrganicTextContentSpan">Should be skipped</div>
    </li>`;

  const results = parseYandexHtml(html, 10);
  assert.equal(results.length, 1);
  assert.equal(results[0].url, "https://example.com/yandex");
});
