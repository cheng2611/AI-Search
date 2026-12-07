/**
 * 测试专用 ESM resolve hook。
 *
 * 源码使用 Next.js 风格的“无扩展名”相对导入（如 `./env`），
 * 而 Node 原生 ESM 要求完整扩展名。这里在解析失败时依次尝试
 * `.ts` / `.tsx` / `/index.ts`，让 `node --test` 可以直接跑 TS 源码。
 *
 * Node 24 自带 TypeScript 类型剥离，无需 tsx / ts-node。
 */

import { access } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const CANDIDATES = [".ts", ".tsx", "/index.ts", "/index.tsx"];

async function exists(url) {
  try {
    await access(fileURLToPath(url));
    return true;
  } catch {
    return false;
  }
}

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    if (error?.code !== "ERR_MODULE_NOT_FOUND" && error?.code !== "ERR_UNSUPPORTED_DIR_IMPORT") throw error;
    if (!specifier.startsWith(".") && !specifier.startsWith("/")) throw error;

    const parent = context.parentURL ?? import.meta.url;
    for (const suffix of CANDIDATES) {
      try {
        const resolved = await nextResolve(specifier + suffix, context);
        if (resolved?.url && (await exists(resolved.url))) return resolved;
      } catch {
        // 尝试下一个后缀
      }
    }

    // 兜底：手动拼 URL
    try {
      const base = new URL(specifier, parent);
      for (const suffix of CANDIDATES) {
        const candidate = new URL(base.href + suffix);
        if (await exists(candidate)) {
          return { url: candidate.href, shortCircuit: true, format: "module" };
        }
      }
    } catch {
      // 忽略
    }

    throw error;
  }
}
