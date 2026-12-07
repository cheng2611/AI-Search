/**
 * 环境变量读取与校验。
 *
 * 设计原则：
 * - 不在模块加载时抛错，避免 `next build` 预渲染阶段因缺少变量而失败；
 * - 需要密钥的地方显式调用 `requireSessionSecret()`，在请求期给出可读错误；
 * - 结果按进程缓存，测试可调用 `resetEnvCache()`。
 *
 * 本版本不依赖 Redis / KV：API Key 与引擎配置全部来自环境变量。
 */

export class EnvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EnvError";
  }
}

export interface AppEnv {
  /** 管理员密码的 scrypt 哈希（推荐） */
  adminPasswordHash: string | null;
  /** 管理员明文密码（仅本地调试，生产不推荐） */
  adminPassword: string | null;
  /** 会话加密密钥；未配置时为 null，会话相关操作会抛 EnvError */
  sessionSecret: string | null;
  /** 环境变量注入的 API Key（逗号/空格/换行分隔） */
  apiKeys: string[];
  defaultEngines: string[];
  defaultLanguage: string;
  engineTimeoutMs: number;
  cacheTtlSeconds: number;
  rateLimitPerMinute: number;
  adminSessionHours: number;
  summaryTopN: number;
  summaryMaxChars: number;
  summaryTimeoutMs: number;
  braveApiKey: string | null;
  searxngUrl: string | null;
  searxngEngines: string[];
  engineRelevanceThreshold: number;
  siteName: string;
  isProd: boolean;
}

const DEFAULT_ENGINES = [
  "sogou",
  "so360",
  "baidu",
  "bing",
  "google",
  "yahoo",
  "startpage",
  "qwant",
  "ecosia",
  "yandex",
  "wikipedia",
  "stackexchange",
];

function str(name: string): string | null {
  const raw = process.env[name];
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  return value.length > 0 ? value : null;
}

function int(name: string, fallback: number, min: number, max: number): number {
  const raw = str(name);
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function float(name: string, fallback: number, min: number, max: number): number {
  const raw = str(name);
  if (!raw) return fallback;
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function list(name: string, fallback: string[]): string[] {
  const raw = str(name);
  if (!raw) return fallback;
  const items = raw
    .split(/[,\s]+/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return items.length > 0 ? Array.from(new Set(items)) : fallback;
}

/** 保留大小写的列表解析：API Key 区分大小写，不能走 list() 的小写归一化 */
function listExact(name: string, fallback: string[]): string[] {
  const raw = str(name);
  if (!raw) return fallback;
  const items = raw
    .split(/[,\s]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length > 0 ? Array.from(new Set(items)) : fallback;
}

let cached: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cached) return cached;

  cached = {
    adminPasswordHash: str("ADMIN_PASSWORD_HASH"),
    adminPassword: str("ADMIN_PASSWORD"),
    sessionSecret: str("SESSION_SECRET") ?? str("AUTH_SECRET"),
    apiKeys: listExact("API_KEYS", []),
    defaultEngines: list("SEARCH_ENGINES", DEFAULT_ENGINES),
    defaultLanguage: str("DEFAULT_LANGUAGE") ?? "zh-CN",
    engineTimeoutMs: int("ENGINE_TIMEOUT_MS", 6000, 1000, 20000),
    cacheTtlSeconds: int("SEARCH_CACHE_TTL", 60, 0, 3600),
    rateLimitPerMinute: int("RATE_LIMIT_PER_MINUTE", 30, 1, 600),
    adminSessionHours: int("ADMIN_SESSION_HOURS", 12, 1, 168),
    summaryTopN: int("SUMMARY_TOP_N", 5, 1, 10),
    summaryMaxChars: int("SUMMARY_MAX_CHARS", 600, 200, 1200),
    summaryTimeoutMs: int("SUMMARY_TIMEOUT_MS", 2500, 800, 6000),
    braveApiKey: str("BRAVE_API_KEY"),
    searxngUrl: str("SEARXNG_URL"),
    searxngEngines: list("SEARXNG_ENGINES", []),
    engineRelevanceThreshold: float("ENGINE_RELEVANCE_THRESHOLD", 0.8, 0.5, 1),
    siteName: str("SITE_NAME") ?? "AI Search",
    isProd: process.env.NODE_ENV === "production",
  };

  return cached;
}

export function resetEnvCache(): void {
  cached = null;
}

/** 会话密钥必须存在且足够长；在请求期调用以给出明确错误。 */
export function requireSessionSecret(): string {
  const secret = getEnv().sessionSecret;
  if (!secret) {
    throw new EnvError(
      "SESSION_SECRET 未配置：请设置至少 16 个字符的随机字符串（可用 `npm run generate-secret` 生成），用于加密管理员会话 Cookie。",
    );
  }
  if (secret.length < 16) {
    throw new EnvError("SESSION_SECRET 太短：至少需要 16 个字符，建议 32 字符以上随机串。");
  }
  return secret;
}

export function isAdminConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.adminPasswordHash || env.adminPassword);
}
