#!/usr/bin/env node
/**
 * 生成 ADMIN_PASSWORD_HASH。
 *
 * 校验链路：浏览器 SHA-256(密码) → 服务端 scrypt(摘要) 与环境变量比对。
 * 因此这里对「SHA-256 摘要」做 scrypt，明文密码不会出现在环境变量或磁盘中。
 *
 * 用法：
 *   npm run hash-password -- "你的密码"
 *   node scripts/hash-password.mjs              # 交互输入（不回显）
 *   echo "你的密码" | node scripts/hash-password.mjs --stdin
 */

import { createHash, randomBytes, scryptSync } from "node:crypto";
import { stdin, stdout } from "node:process";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

function sha256Hex(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hashVerifier(verifier) {
  const salt = randomBytes(16);
  const hash = scryptSync(verifier, salt, 32, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 128 * SCRYPT_N * SCRYPT_R * 2,
  });
  return ["scrypt", SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString("base64url"), hash.toString("base64url")].join("$");
}

function askHidden(question) {
  return new Promise((resolve) => {
    if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
      resolve("");
      return;
    }

    stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();

    let value = "";

    const onData = (buffer) => {
      const text = buffer.toString("utf8");

      for (const char of text) {
        if (char === "\r" || char === "\n" || char === "\u0004") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener("data", onData);
          stdout.write("\n");
          resolve(value);
          return;
        }
        if (char === "\u0003") {
          stdin.setRawMode(false);
          stdout.write("\n已取消\n");
          process.exit(130);
        }
        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
          continue;
        }
        value += char;
      }
    };

    stdin.on("data", onData);
  });
}

async function readStdin() {
  let data = "";
  for await (const chunk of stdin) {
    data += chunk.toString("utf8");
  }
  return data.trim();
}

async function main() {
  const args = process.argv.slice(2);
  const useStdin = args.includes("--stdin");
  let password = args.find((arg) => !arg.startsWith("--"));

  if (useStdin) {
    password = await readStdin();
  } else if (!password) {
    if (!stdin.isTTY) {
      console.error('用法：npm run hash-password -- "你的密码"');
      console.error("   或：echo '你的密码' | node scripts/hash-password.mjs --stdin");
      process.exit(1);
    }
    password = await askHidden("输入管理员密码（输入不回显）：");
    const confirm = await askHidden("再次输入确认：");
    if (password !== confirm) {
      console.error("两次输入不一致");
      process.exit(1);
    }
  }

  if (!password || password.length < 8) {
    console.error("密码至少 8 位（建议 16 位以上，或使用长随机串）");
    process.exit(1);
  }

  const digest = sha256Hex(password);
  const hash = hashVerifier(digest);

  console.log("");
  console.log("把下面这行加入 .env.local / Vercel 环境变量：");
  console.log("");
  console.log(`ADMIN_PASSWORD_HASH="${hash}"`);
  console.log("");
  console.log("说明：");
  console.log("  · 浏览器登录时先对密码做 SHA-256，再发送摘要；");
  console.log("  · 服务端用 scrypt 校验摘要，环境变量中不含明文密码；");
  console.log("  · 忘记密码时重新执行本脚本并替换环境变量即可。");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
