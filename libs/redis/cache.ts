import { redis } from './redisClient';

type CacheAsideOptions = {
  /**
   * If true, cache set failures will be ignored (default).
   * Keeping this as an option makes the learning explicit.
   */
  ignoreSetErrors?: boolean;
};

function safeJsonParse<T>(value: string): T | null {
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

/**
 * Cache-aside (production-correct):
 * - Try Redis first
 * - Fallback to loader on miss or Redis failure
 * - TTL-based expiry
 * - JSON serialization
 */
export async function cacheAside<T>(
  key: string,
  ttlSeconds: number,
  loader: () => Promise<T>,
  options: CacheAsideOptions = {},
): Promise<T> {
  try {
    const cached = await redis.get(key);
    if (cached !== null) {
      const parsed = safeJsonParse<T>(cached);
      if (parsed !== null) return parsed;
      // If corrupt JSON slips in, treat as cache miss.
    }
  } catch (err: unknown) {
    // Redis down/unreachable: degrade gracefully to DB.
    console.warn(`[cache] get failed for key="${key}"`, err);
  }

  const value = await loader();

  const ignoreSetErrors = options.ignoreSetErrors ?? true;
  try {
    // EX sets TTL in seconds
    await redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  } catch (err: unknown) {
    if (!ignoreSetErrors) throw err;
    console.warn(`[cache] set failed for key="${key}"`, err);
  }

  return value;
}

export async function invalidate(keys: string | readonly string[]): Promise<void> {
  const toDelete = Array.isArray(keys) ? [...keys] : [keys];
  if (toDelete.length === 0) return;

  try {
    await redis.del(...toDelete);
  } catch (err: unknown) {
    // Invalidation must never break writes; the system should remain correct via DB source-of-truth.
    console.warn(`[cache] invalidate failed for keys="${toDelete.join(',')}"`, err);
  }
}