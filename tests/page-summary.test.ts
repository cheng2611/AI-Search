import assert from "node:assert/strict";
import { test } from "node:test";
import {
  extractSummaryFromHtml,
  isPrivateHost,
  truncateSummary,
} from "../src/lib/page-summary.ts";

test("isPrivateHost 拒绝本机/私网/元数据地址", () => {
  for (const host of [
    "localhost",
    "127.0.0.1",
    "10.1.2.3",
    "192.168.1.1",
    "172.20.0.1",
    "169.254.169.254",
    "::1",
    "fd00::1",
    "metadata.google.internal",
    "printer.local",
  ]) {
    assert.equal(isPrivateHost(host), true, host);
  }

  for (const host of ["nextjs.org", "www.example.com", "8.8.8.8", "2001:4860:4860::8888"]) {
    assert.equal(isPrivateHost(host), false, host);
  }
});

test("extractSummaryFromHtml 去掉导航/脚本并保留正文", () => {
  const html = `<!doctype html>
    <html><head><title>t</title><style>.x{}</style><script>alert(1)</script></head>
    <body>
      <nav>Home About Contact</nav>
      <article>
        <h1>Next.js App Router</h1>
        <p>The App Router uses React Server Components by default and supports nested layouts, streaming and Server Actions.</p>
        <p>It is located in the app directory and replaces the Pages Router for new applications.</p>
      </article>
      <footer>Copyright footer</footer>
    </body></html>`;

  const summary = extractSummaryFromHtml(html, 600);

  assert.match(summary, /App Router uses React Server Components/);
  assert.match(summary, /app directory/);
  assert.equal(summary.includes("alert(1)"), false);
  assert.equal(summary.includes("Home About Contact"), false);
  assert.equal(summary.includes("Copyright footer"), false);
});

test("truncateSummary 限制长度并加省略号", () => {
  const text = "A".repeat(100);
  const truncated = truncateSummary(text, 40);

  assert.ok(truncated.length <= 40);
  assert.ok(truncated.endsWith("…"));
  assert.equal(truncateSummary("short", 40), "short");
  assert.equal(truncateSummary("  a   b  ", 40), "a b");
});

test("extractSummaryFromHtml 对空内容返回空串", () => {
  assert.equal(extractSummaryFromHtml("", 600), "");
  assert.equal(extractSummaryFromHtml("<html><body><script>x</script></body></html>", 600), "");
});
