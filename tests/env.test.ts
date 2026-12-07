import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { getEnv, isAdminConfigured, requireSessionSecret, resetEnvCache } from "../src/lib/env.ts";

beforeEach(() => {
  for (const key of [
    "API_KEYS",
    "SESSION_SECRET",
    "AUTH_SECRET",
    "ADMIN_PASSWORD",
    "ADMIN_PASSWORD_HASH",
    "SEARCH_ENGINES",
    "DEFAULT_LANGUAGE",
    "RATE_LIMIT_PER_MINUTE",
    "ENGINE_TIMEOUT_MS",
    "SEARCH_CACHE_TTL",
    "ADMIN_SESSION_HOURS",
    "BRAVE_API_KEY",
    "SEARXNG_URL",
    "SITE_NAME",
  ]) {
    delete process.env[key];
  }
  resetEnvCache();
});

test("默认值：引擎、语言、限流、缓存、会话", () => {
  const env = getEnv();
  assert.deepEqual(env.defaultEngines, ["sogou", "so360", "baidu", "bing", "google", "yahoo", "startpage", "qwant", "ecosia", "yandex", "wikipedia", "stackexchange"]);
  assert.equal(env.defaultLanguage, "zh-CN");
  assert.equal(env.rateLimitPerMinute, 30);
  assert.equal(env.engineTimeoutMs, 6000);
  assert.equal(env.cacheTtlSeconds, 60);
  assert.equal(env.adminSessionHours, 12);
  assert.equal(env.sessionSecret, null);
  assert.deepEqual(env.apiKeys, []);
});

test("API_KEYS 支持逗号/空格/换行分隔并去重", () => {
  process.env.API_KEYS = "sk_a, sk_b\nsk_c   sk_a";
  resetEnvCache();
  assert.deepEqual(getEnv().apiKeys, ["sk_a", "sk_b", "sk_c"]);
});

test("API_KEYS 保留大小写（API Key 区分大小写）", () => {
  process.env.API_KEYS = "sk_live_MixedCase_ABC, sk_live_second_DEF";
  resetEnvCache();
  assert.deepEqual(getEnv().apiKeys, ["sk_live_MixedCase_ABC", "sk_live_second_DEF"]);
});

test("SEARCH_ENGINES 解析为小写并去重", () => {
  process.env.SEARCH_ENGINES = "Bing, DUCKDUCKGO, bing";
  resetEnvCache();
  assert.deepEqual(getEnv().defaultEngines, ["bing", "duckduckgo"]);
});

test("数值型环境变量做边界钳制", () => {
  process.env.RATE_LIMIT_PER_MINUTE = "9999";
  process.env.ENGINE_TIMEOUT_MS = "10";
  process.env.SEARCH_CACHE_TTL = "-5";
  process.env.ADMIN_SESSION_HOURS = "0";
  resetEnvCache();

  const env = getEnv();
  assert.equal(env.rateLimitPerMinute, 600);
  assert.equal(env.engineTimeoutMs, 1000);
  assert.equal(env.cacheTtlSeconds, 0);
  assert.equal(env.adminSessionHours, 1);
});

test("管理员密码配置检测与会话密钥校验", () => {
  assert.equal(isAdminConfigured(), false);
  process.env.ADMIN_PASSWORD = "secret";
  resetEnvCache();
  assert.equal(isAdminConfigured(), true);

  assert.throws(() => requireSessionSecret(), /SESSION_SECRET/);

  process.env.SESSION_SECRET = "short";
  resetEnvCache();
  assert.throws(() => requireSessionSecret(), /太短/);

  process.env.SESSION_SECRET = "0123456789abcdef0123456789abcdef";
  resetEnvCache();
  assert.equal(requireSessionSecret(), process.env.SESSION_SECRET);
});

test("SITE_NAME / 可选引擎变量", () => {
  process.env.SITE_NAME = "My Search";
  process.env.BRAVE_API_KEY = "brave-key";
  process.env.SEARXNG_URL = "https://searx.example";
  resetEnvCache();

  const env = getEnv();
  assert.equal(env.siteName, "My Search");
  assert.equal(env.braveApiKey, "brave-key");
  assert.equal(env.searxngUrl, "https://searx.example");
});
