import { Redis } from "ioredis";

/**
 * سقف درخواست مسیرهای پرهزینهٔ هوش مصنوعی (OWASP LLM10).
 *
 * در production و dev با Redis توزیع‌شده است تا چند replica هم سقف مشترک داشته
 * باشند؛ اگر Redis در دسترس نباشد موقتاً شمارندهٔ حافظه‌ای همان نمونه جایگزین
 * می‌شود (کار اپ متوقف نمی‌شود) و پس از چند ثانیه دوباره Redis امتحان می‌شود.
 * در تست‌ها (NODE_ENV=test) فقط حافظه‌ای است تا تست‌ها به Redis وابسته نباشند.
 */

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface AiRateLimiter {
  hit(key: string): Promise<RateLimitResult>;
  close(): Promise<void>;
}

export const AI_RATE_LIMIT = 30;
export const AI_RATE_WINDOW_MS = 60_000;

/** شمارندهٔ پنجرهٔ ثابت در حافظه؛ برای تست و پشتیبان هنگام قطع Redis. */
export function createMemoryAiRateLimiter(
  limit = AI_RATE_LIMIT,
  windowMs = AI_RATE_WINDOW_MS,
  now: () => number = Date.now,
): AiRateLimiter {
  const hits = new Map<string, number[]>();
  return {
    async hit(key) {
      const at = now();
      const recent = (hits.get(key) ?? []).filter((stamp) => at - stamp < windowMs);
      if (recent.length >= limit) {
        hits.set(key, recent);
        const oldest = recent[0] ?? at;
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((windowMs - (at - oldest)) / 1000)),
        };
      }
      recent.push(at);
      hits.set(key, recent);
      if (hits.size > 10_000) {
        for (const [entry, stamps] of hits) {
          const last = stamps[stamps.length - 1];
          if (last === undefined || at - last >= windowMs) hits.delete(entry);
        }
      }
      return { allowed: true, retryAfterSeconds: 0 };
    },
    async close() {},
  };
}

/** شمارندهٔ مشترک در Redis با پنجرهٔ ثابت و TTL خودکار کلید. */
export function createRedisAiRateLimiter(
  redisUrl: string,
  limit = AI_RATE_LIMIT,
  windowMs = AI_RATE_WINDOW_MS,
  now: () => number = Date.now,
): AiRateLimiter {
  const connection = new Redis(redisUrl, {
    lazyConnect: true,
    enableOfflineQueue: false,
    connectTimeout: 1_000,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
  });
  connection.on("error", () => undefined);
  const memory = createMemoryAiRateLimiter(limit, windowMs, now);
  let redisDownUntil = 0;

  return {
    async hit(key) {
      if (now() >= redisDownUntil) {
        const window = Math.floor(now() / windowMs);
        const redisKey = `dana:rl:ai:${window}:${key}`;
        try {
          if (connection.status === "wait") await connection.connect();
          const count = await connection.incr(redisKey);
          if (count === 1) await connection.pexpire(redisKey, windowMs);
          if (count > limit) {
            const ttl = await connection.pttl(redisKey);
            return {
              allowed: false,
              retryAfterSeconds: Math.max(1, Math.ceil((ttl > 0 ? ttl : windowMs) / 1000)),
            };
          }
          return { allowed: true, retryAfterSeconds: 0 };
        } catch {
          // Redis در دسترس نیست: ۳۰ ثانیه با شمارندهٔ محلی ادامه بده.
          redisDownUntil = now() + 30_000;
        }
      }
      return memory.hit(key);
    },
    async close() {
      connection.disconnect();
    },
  };
}

export function createAiRateLimiter(options: {
  redisUrl: string;
  nodeEnv?: string;
  limit?: number;
}): AiRateLimiter {
  if (options.nodeEnv === "test") {
    return createMemoryAiRateLimiter(options.limit);
  }
  return createRedisAiRateLimiter(options.redisUrl, options.limit);
}
