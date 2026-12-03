import assert from "node:assert/strict";
import { test } from "node:test";
import {
  aesDecrypt,
  aesEncrypt,
  apiKeyHash,
  generateApiKey,
  hashPasswordVerifier,
  maskSecret,
  safeEqual,
  sha256Hex,
  verifyPasswordHash,
} from "../src/lib/crypto.ts";

test("sha256Hex 输出稳定且为 64 位十六进制", () => {
  assert.equal(
    sha256Hex("hello"),
    "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
  );
  assert.match(sha256Hex("任意中文"), /^[a-f0-9]{64}$/);
});

test("safeEqual 对相同/不同/长度不同的输入返回正确结果", () => {
  assert.equal(safeEqual("sk_live_abc", "sk_live_abc"), true);
  assert.equal(safeEqual("sk_live_abc", "sk_live_abd"), false);
  assert.equal(safeEqual("short", "a-lot-longer-value"), false);
});

test("scrypt 密码校验：正确通过、错误拒绝、格式异常拒绝", () => {
  const digest = sha256Hex("correct horse battery staple");
  const stored = hashPasswordVerifier(digest);

  assert.match(stored, /^scrypt\$16384\$8\$1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
  assert.equal(verifyPasswordHash(digest, stored), true);
  assert.equal(verifyPasswordHash(sha256Hex("wrong password"), stored), false);
  assert.equal(verifyPasswordHash(digest, "not-a-valid-hash"), false);
  assert.equal(verifyPasswordHash(digest, "scrypt$1$1$1$aaa$bbb"), false);
});

test("AES-256-GCM 加密可往返，篡改后返回 null", () => {
  const secret = "test-session-secret-0123456789abcdef";
  const token = aesEncrypt(JSON.stringify({ sub: "admin", exp: Date.now() + 1000 }), secret);

  assert.match(token, /^v1\./);
  const plaintext = aesDecrypt(token, secret);
  assert.ok(plaintext);
  assert.equal(JSON.parse(plaintext).sub, "admin");

  // 换密钥无法解密
  assert.equal(aesDecrypt(token, "another-secret-0123456789abcdef"), null);

  // 篡改密文导致 GCM 校验失败
  const parts = token.split(".");
  const tampered = [parts[0], parts[1], parts[2], `${parts[3].slice(0, -2)}aa`].join(".");
  assert.equal(aesDecrypt(tampered, secret), null);

  assert.equal(aesDecrypt("garbage", secret), null);
});

test("API Key 生成格式、哈希与掩码", () => {
  const generated = generateApiKey();

  assert.match(generated.plaintext, /^sk_live_[A-Za-z0-9]{36}$/);
  assert.match(generated.id, /^key_[A-Za-z0-9]{12}$/);
  assert.equal(generated.hash, sha256Hex(generated.plaintext));
  assert.equal(generated.hash, apiKeyHash(generated.plaintext));
  assert.equal(generated.prefix, generated.plaintext.slice(0, 12));
  assert.match(maskSecret(generated.plaintext), /^sk_live_[A-Za-z0-9]{4}…[A-Za-z0-9]{4}$/);

  const second = generateApiKey();
  assert.notEqual(second.plaintext, generated.plaintext);
});
