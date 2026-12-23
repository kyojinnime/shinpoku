export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check: (key: string, now?: number) => RateLimitResult;
}

const PRUNE_THRESHOLD = 5000;

/** Fixed-window limiter in-memory per isolate; cukup untuk single-tenant. */
export function createRateLimiter(options: {
  limit: number;
  windowMs: number;
}): RateLimiter {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return {
    check(key, now = Date.now()) {
      const existing = buckets.get(key);
      if (!existing || existing.resetAt <= now) {
        if (buckets.size >= PRUNE_THRESHOLD) {
          for (const [bucketKey, bucket] of buckets) {
            if (bucket.resetAt <= now) {
              buckets.delete(bucketKey);
            }
          }
        }
        buckets.set(key, { count: 1, resetAt: now + options.windowMs });
        return {
          allowed: true,
          remaining: options.limit - 1,
          retryAfterSeconds: 0,
        };
      }
      if (existing.count >= options.limit) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((existing.resetAt - now) / 1000)
          ),
        };
      }
      existing.count += 1;
      return {
        allowed: true,
        remaining: options.limit - existing.count,
        retryAfterSeconds: 0,
      };
    },
  };
}
