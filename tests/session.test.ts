import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { aesEncrypt } from "../src/lib/crypto.ts";
import { resetEnvCache } from "../src/lib/env.ts";
import { createSessionToken, verifySessionToken } from "../src/lib/session-token.ts";

const SECRET = "test-session-secret-0123456789abcdef";

beforeEach(() => {
  process.env.SESSION_SECRET = SECRET;
  process.env.ADMIN_SESSION_HOURS = "12";
  resetEnvCache();
});

test("合法会话 token 可验证", () => {
  const now = Date.now();
  const token = createSessionToken(now);
  const session = verifySessionToken(token, now + 1000);

  assert.ok(session);
  assert.equal(session?.sub, "admin");
  assert.equal(session?.v, 1);
  assert.ok((session?.exp ?? 0) > now);
});

test("篡改 token / 错误密钥无法通过", () => {
  const token = createSessionToken();
  const tampered = `${token.slice(0, -2)}aa`;
  assert.equal(verifySessionToken(tampered), null);

  process.env.SESSION_SECRET = "another-session-secret-0123456789";
  resetEnvCache();
  assert.equal(verifySessionToken(token), null);
});

test("过期 token 被拒绝", () => {
  const now = Date.now();
  const token = createSessionToken(now - 13 * 60 * 60 * 1000);
  assert.equal(verifySessionToken(token, now), null);
});

test("未来签发时间（>60s）被拒绝", () => {
  const now = Date.now();
  const token = createSessionToken(now + 24 * 60 * 60 * 1000);
  assert.equal(verifySessionToken(token, now), null);
});

test("sub 非 admin 或有效期超过配置上限的 token 被拒绝", () => {
  const now = Date.now();
  const wrongSub = aesEncrypt(
    JSON.stringify({ sub: "user", iat: now, exp: now + 60_000, v: 1 }),
    SECRET,
  );
  assert.equal(verifySessionToken(wrongSub, now), null);

  const tooLong = aesEncrypt(
    JSON.stringify({ sub: "admin", iat: now, exp: now + 24 * 60 * 60 * 1000, v: 1 }),
    SECRET,
  );
  assert.equal(verifySessionToken(tooLong, now), null);
});

test("SESSION_SECRET 缺失时：创建抛错、验证返回 null", () => {
  const token = createSessionToken();
  delete process.env.SESSION_SECRET;
  resetEnvCache();

  assert.equal(verifySessionToken(token), null);
  assert.throws(() => createSessionToken(), /SESSION_SECRET/);
});
