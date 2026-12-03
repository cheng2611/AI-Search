import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBingRss } from "../src/lib/engines/bing.ts";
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
