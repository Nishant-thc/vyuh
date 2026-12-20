/**
 * Lightweight per-instance sliding-window rate limiter for MCP & AI routes.
 */
const globalForRateLimit = globalThis as unknown as {
  __vyuhRateLimit?: Map<string, { count: number; resetAt: number }>;
};

const buckets =
  globalForRateLimit.__vyuhRateLimit ??
  (globalForRateLimit.__vyuhRateLimit = new Map<string, { count: number; resetAt: number }>());

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs = 60_000
): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const now = Date.now();
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    if (buckets.size > 2000) {
      const firstKey = buckets.keys().next().value;
      if (firstKey) buckets.delete(firstKey);
    }
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfterSec: Math.ceil(windowMs / 1000) };
  }

  existing.count += 1;
  if (existing.count > limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  return {
    allowed: true,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSec: Math.ceil((existing.resetAt - now) / 1000),
  };
}
