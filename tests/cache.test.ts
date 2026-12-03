import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { cacheClear, cacheGet, cacheSet, cacheSize } from "../src/lib/cache.ts";

beforeEach(() => {
  cacheClear();
});

test("缓存写入/读取/覆盖", () => {
  cacheSet("k", { hello: "world" }, 60);
  assert.deepEqual(cacheGet("k"), { hello: "world" });

  cacheSet("k", { hello: "next" }, 60);
  assert.deepEqual(cacheGet("k"), { hello: "next" });
  assert.equal(cacheGet("missing"), null);
});

test("ttl <= 0 不写入", () => {
  cacheSet("no", 1, 0);
  assert.equal(cacheGet("no"), null);
});

test("缓存条目上限与清理", () => {
  for (let index = 0; index < 320; index += 1) {
    cacheSet(`key-${index}`, index, 60);
  }
  assert.ok(cacheSize() <= 300);
  cacheClear();
  assert.equal(cacheSize(), 0);
});
