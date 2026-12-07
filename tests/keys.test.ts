import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { authenticateApiKey, listApiKeys } from "../src/lib/keys.ts";
import { resetEnvCache } from "../src/lib/env.ts";

beforeEach(() => {
  process.env.API_KEYS = "sk_live_test_key_1, sk_live_test_key_2";
  process.env.SESSION_SECRET = "test-session-secret-0123456789abcdef";
  process.env.SEARCH_ENGINES = "bing,duckduckgo";
  delete process.env.ADMIN_PASSWORD;
  delete process.env.ADMIN_PASSWORD_HASH;
  resetEnvCache();
});

test("环境变量 Key 可以通过鉴权，错误 Key 被拒绝", async () => {
  const ok = await authenticateApiKey("sk_live_test_key_1");
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.source, "env");
    assert.equal(ok.keyId, "env_1");
  }

  const second = await authenticateApiKey("sk_live_test_key_2");
  assert.equal(second.ok, true);

  const invalid = await authenticateApiKey("sk_live_wrong");
  assert.equal(invalid.ok, false);

  const missing = await authenticateApiKey(null);
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.reason, "missing");
});

test("listApiKeys 只返回环境变量 Key，且不明文暴露", async () => {
  const keys = await listApiKeys();

  assert.equal(keys.length, 2);
  for (const key of keys) {
    assert.equal(key.source, "env");
    assert.equal(key.enabled, true);
    assert.ok(key.prefix.includes("…"));
    assert.equal(key.prefix.includes("0000000000000001"), false);
    assert.deepEqual(key.scopes, ["search"]);
  }
});

test("未配置 API_KEYS 时列表为空、鉴权失败", async () => {
  delete process.env.API_KEYS;
  resetEnvCache();

  assert.deepEqual(await listApiKeys(), []);
  const auth = await authenticateApiKey("sk_live_anything");
  assert.equal(auth.ok, false);
});

test("API Key 区分大小写，大小写错误应失败", async () => {
  process.env.API_KEYS = "sk_live_MixedCaseKey_ABC";
  resetEnvCache();

  const exact = await authenticateApiKey("sk_live_MixedCaseKey_ABC");
  assert.equal(exact.ok, true);

  const lower = await authenticateApiKey("sk_live_mixedcasekey_abc");
  assert.equal(lower.ok, false);
});
