/**
 * 进程内固定窗口限流。
 *
 * 不依赖 Redis/KV：每个 Serverless 实例独立计数，多实例部署时实际配额
 * 约为「实例数 × 配置值」。登录额外叠加实例级总上限，避免单实例被无限爆破。
 */

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** 窗口重置时间（毫秒时间戳） */
  resetAt: number;
  retryAfterSec: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

function prune(now: number): void {
  if (buckets.size < 10_000) return;
  for (const [key, value] of buckets) {
    if (value.resetAt <= now) buckets.delete(key);
  }
}

export function rateLimit(
  bucket: string,
  limit: number,
  windowSeconds: number,
  now: number = Date.now(),
): RateLimitResult {
  prune(now);

  const windowMs = windowSeconds * 1000;
  const resetAt = Math.floor(now / windowMs) * windowMs + windowMs;
  const existing = buckets.get(bucket);

  if (!existing || existing.resetAt <= now) {
    buckets.set(bucket, { count: 1, resetAt });
    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - 1),
      resetAt,
      retryAfterSec: 0,
    };
  }

  existing.count += 1;
  return {
    allowed: existing.count <= limit,
    limit,
    remaining: Math.max(0, limit - existing.count),
    resetAt: existing.resetAt,
    retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
  };
}

/** 成功登录后回退该 IP 的计数 */
export function resetRateLimit(bucket: string): void {
  buckets.delete(bucket);
}

/** 仅测试使用 */
export function resetRateLimitsForTests(): void {
  buckets.clear();
}
