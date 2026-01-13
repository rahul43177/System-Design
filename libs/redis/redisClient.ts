import Redis from 'ioredis';

/**
 * Single Redis client for the whole process.
 *
 * Configure via:
 * - REDIS_URL (preferred), e.g. redis://localhost:6379 (local) or redis://redis:6379 (docker network)
 */
const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';

export const redis = new Redis(redisUrl, {
  // Keep reads snappy when Redis is down (ioredis will fail fast rather than hanging forever).
  connectTimeout: 1_000,
  maxRetriesPerRequest: 1,
  lazyConnect: false,
});

redis.on('error', (err: unknown) => {
  // Never crash the process due to Redis; callers should handle failures.
  console.warn('[redis] error:', err);
});

redis.on('connect', () => {
  console.log('[redis] connected:', redisUrl);
});