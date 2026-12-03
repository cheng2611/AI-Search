import { API_KEY_SCOPES } from "./constants";
import { maskSecret, safeEqual } from "./crypto";
import { getEnv } from "./env";

/**
 * API Key 只来自 `API_KEYS` 环境变量。
 * 没有数据库/Redis：不支持在后台动态生成、停用或吊销 Key；
 * 轮换方式是修改环境变量并重新部署。
 */

export interface ApiKeyView {
  id: string;
  name: string;
  /** 掩码后的 Key，仅用于展示 */
  prefix: string;
  source: "env";
  createdAt: 0;
  lastUsedAt: null;
  expiresAt: null;
  enabled: true;
  scopes: string[];
  usage: 0;
}

export type ApiKeyAuth =
  | {
      ok: true;
      keyId: string;
      keyName: string;
      source: "env";
      scopes: string[];
    }
  | { ok: false; reason: "missing" | "invalid" };

export function envApiKeyViews(): ApiKeyView[] {
  return getEnv().apiKeys.map((key, index) => ({
    id: `env_${index + 1}`,
    name: `环境变量 Key #${index + 1}`,
    prefix: maskSecret(key),
    source: "env" as const,
    createdAt: 0 as const,
    lastUsedAt: null,
    expiresAt: null,
    enabled: true as const,
    scopes: [...API_KEY_SCOPES],
    usage: 0 as const,
  }));
}

export async function listApiKeys(): Promise<ApiKeyView[]> {
  return envApiKeyViews();
}

export function extractApiKey(request: Request): string | null {
  const headerKey = request.headers.get("x-api-key");
  if (headerKey?.trim()) return headerKey.trim();

  const authorization = request.headers.get("authorization");
  if (authorization) {
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    if (match?.[1]) return match[1].trim();
  }

  // 不接受 URL 查询参数传 Key：避免密钥进入访问日志、Referer 与浏览器历史
  return null;
}

export async function authenticateApiKey(raw: string | null): Promise<ApiKeyAuth> {
  if (!raw) return { ok: false, reason: "missing" };
  const key = raw.trim();
  if (key.length < 8) return { ok: false, reason: "invalid" };

  const envKeys = getEnv().apiKeys;
  for (let index = 0; index < envKeys.length; index += 1) {
    if (safeEqual(key, envKeys[index])) {
      return {
        ok: true,
        keyId: `env_${index + 1}`,
        keyName: `环境变量 Key #${index + 1}`,
        source: "env",
        scopes: [...API_KEY_SCOPES],
      };
    }
  }

  return { ok: false, reason: "invalid" };
}
