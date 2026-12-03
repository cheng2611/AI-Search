import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { rateLimit, resetRateLimit, resetRateLimitsForTests } from "../src/lib/rate-limit.ts";

beforeEach(() => {
  resetRateLimitsForTests();
});

const NOW = 1_800_000_000_000; // 固定时间，避免跨窗口边界导致偶发失败

test("固定窗口限流：达到上限后拒绝", () => {
  const first = rateLimit("test:ip", 2, 60, NOW);
  const second = rateLimit("test:ip", 2, 60, NOW);
  const third = rateLimit("test:ip", 2, 60, NOW);

  assert.equal(first.allowed, true);
  assert.equal(first.remaining, 1);
  assert.equal(second.allowed, true);
  assert.equal(second.remaining, 0);
  assert.equal(third.allowed, false);
  assert.ok(third.retryAfterSec > 0);
});

test("重置桶后恢复", () => {
  rateLimit("test:reset", 1, 60, NOW);
  assert.equal(rateLimit("test:reset", 1, 60, NOW).allowed, false);

  resetRateLimit("test:reset");
  assert.equal(rateLimit("test:reset", 1, 60, NOW).allowed, true);
});

test("不同桶互不影响", () => {
  rateLimit("test:a", 1, 60, NOW);
  assert.equal(rateLimit("test:a", 1, 60, NOW).allowed, false);
  assert.equal(rateLimit("test:b", 1, 60, NOW).allowed, true);
});
