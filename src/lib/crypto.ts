import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

/**
 * 密码学工具。
 *
 * 密码校验链路（“前端加密”的具体实现）：
 *   浏览器 WebCrypto 计算 SHA-256(password) → 只把 64 位十六进制摘要发给服务端
 *   → 服务端 scrypt(摘要) 与环境变量中的 ADMIN_PASSWORD_HASH 比对
 *   → 通过后签发 AES-256-GCM 加密的 HttpOnly 会话 Cookie。
 *
 * 因此：明文密码不出浏览器、不落磁盘、不进日志、不进入环境变量（推荐模式）。
 */

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 32;
const SALT_BYTES = 16;
const AES_VERSION = "v1";

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function toBase64Url(buffer: Buffer): string {
  return buffer.toString("base64url");
}

export function fromBase64Url(value: string): Buffer {
  return Buffer.from(value, "base64url");
}

/**
 * 对“客户端摘要”做 scrypt，生成可存入环境变量的校验串。
 * 格式：scrypt$N$r$p$salt$hash（base64url）
 */
export function hashPasswordVerifier(verifier: string): string {
  const salt = randomBytes(SALT_BYTES);
  const hash = scryptSyncCompat(verifier, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return ["scrypt", SCRYPT_N, SCRYPT_R, SCRYPT_P, toBase64Url(salt), toBase64Url(hash)].join("$");
}

export function verifyPasswordHash(verifier: string, stored: string): boolean {
  try {
    const parts = stored.trim().split("$");
    if (parts.length !== 6 || parts[0] !== "scrypt") return false;
    const N = Number.parseInt(parts[1], 10);
    const r = Number.parseInt(parts[2], 10);
    const p = Number.parseInt(parts[3], 10);
    if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) return false;
    // 防御异常大的参数导致 CPU 打满
    if (N < 1024 || N > 1 << 20 || r < 1 || r > 32 || p < 1 || p > 8) return false;
    const salt = fromBase64Url(parts[4]);
    const expected = fromBase64Url(parts[5]);
    const actual = scryptSyncCompat(verifier, salt, expected.length, { N, r, p });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function scryptSyncCompat(
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number },
): Buffer {
  return scryptSync(password, salt, keylen, {
    N: options.N,
    r: options.r,
    p: options.p,
    maxmem: 128 * options.N * options.r * 2,
  });
}

/** AES-256-GCM 加密，返回 v1.<iv>.<tag>.<ciphertext> */
export function aesEncrypt(plaintext: string, secret: string): string {
  const key = createHash("sha256").update(secret, "utf8").digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [AES_VERSION, toBase64Url(iv), toBase64Url(tag), toBase64Url(ciphertext)].join(".");
}

export function aesDecrypt(token: string, secret: string): string | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 4 || parts[0] !== AES_VERSION) return null;
    const [, ivPart, tagPart, dataPart] = parts;
    const key = createHash("sha256").update(secret, "utf8").digest();
    const decipher = createDecipheriv("aes-256-gcm", key, fromBase64Url(ivPart));
    decipher.setAuthTag(fromBase64Url(tagPart));
    const plaintext = Buffer.concat([
      decipher.update(fromBase64Url(dataPart)),
      decipher.final(),
    ]);
    return plaintext.toString("utf8");
  } catch {
    return null;
  }
}

const KEY_ALPHABET = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function randomString(length: number): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += KEY_ALPHABET[bytes[i] % KEY_ALPHABET.length];
  }
  return out;
}

export interface GeneratedApiKey {
  id: string;
  plaintext: string;
  hash: string;
  prefix: string;
}

/** 生成 sk_live_<36 位随机> 形式的 API Key；只返回一次明文。 */
export function generateApiKey(): GeneratedApiKey {
  const plaintext = `sk_live_${randomString(36)}`;
  return {
    id: `key_${randomString(12)}`,
    plaintext,
    hash: sha256Hex(plaintext),
    prefix: plaintext.slice(0, 12),
  };
}

export function apiKeyHash(plaintext: string): string {
  return sha256Hex(plaintext.trim());
}

export function maskSecret(secret: string): string {
  if (secret.length <= 12) return "••••••••";
  return `${secret.slice(0, 12)}…${secret.slice(-4)}`;
}
