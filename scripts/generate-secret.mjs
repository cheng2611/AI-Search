#!/usr/bin/env node
/**
 * 生成 SESSION_SECRET（AES-256-GCM 会话加密密钥）。
 * 用法：npm run generate-secret
 */

import { randomBytes } from "node:crypto";

const secret = randomBytes(48).toString("base64url");

console.log("");
console.log("把下面这行加入 .env.local / Vercel 环境变量：");
console.log("");
console.log(`SESSION_SECRET="${secret}"`);
console.log("");
console.log("说明：修改该值会让所有已登录会话立即失效（需要重新登录）。");
