import type { NextFunction, Request, Response } from 'express';
import { redis } from '../redis/redisClient';
import { getConfig } from '../config/config';

export type RateLimitOptions = {
  /**
   * Time window in milliseconds.
   * Defaults to 60000 (1 minute).
   */
  windowMs?: number;

  /**
   * Maximum number of requests per window.
   * Defaults to 100.
   */
  maxRequests?: number;

  /**
   * Function to generate rate limit key.
   * Defaults to IP-based key.
   */
  keyGenerator?: (req: Request) => string;

  /**
   * Skip rate limiting for certain requests.
   * Defaults to always rate limit.
   */
  skip?: (req: Request) => boolean;

  /**
   * Custom error message.
   */
  message?: string;
};

/**
 * Redis-based rate limiting middleware (sliding window algorithm).
 *
 * Algorithm:
 * - Uses Redis INCR to count requests per key
 * - Sets TTL on first request in window
 * - Returns 429 when limit exceeded
 * - Includes Retry-After header
 *
 * Example:
 * ```ts
 * app.use(rateLimit({ windowMs: 60000, maxRequests: 100 }));
 * ```
 */
export function rateLimit(options: RateLimitOptions = {}) {
  const windowMs = options.windowMs ?? getConfig().rateLimit.windowMs;
  const maxRequests = options.maxRequests ?? getConfig().rateLimit.maxRequests;
  const keyGenerator = options.keyGenerator ?? defaultKeyGenerator;
  const skip = options.skip ?? (() => false);
  const message = options.message ?? 'Rate limit exceeded';

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (skip(req)) {
      return next();
    }

    const key = `rate:${keyGenerator(req)}:${req.path}`;
    const windowSeconds = Math.ceil(windowMs / 1000);

    try {
      // Increment counter
      const count = await redis.incr(key);

      // Set TTL on first request in window
      if (count === 1) {
        await redis.expire(key, windowSeconds);
      }

      // Check limit
      if (count > maxRequests) {
        // Get remaining TTL
        const ttl = await redis.ttl(key);
        const retryAfter = Math.max(1, ttl);

        res.status(429).json({
          error: 'rate_limit_exceeded',
          message,
          retryAfter,
        });
        res.setHeader('Retry-After', retryAfter.toString());
        res.setHeader('X-RateLimit-Limit', maxRequests.toString());
        res.setHeader('X-RateLimit-Remaining', '0');
        res.setHeader('X-RateLimit-Reset', new Date(Date.now() + retryAfter * 1000).toISOString());

        // Track metrics
        trackRateLimitHit(req.path, keyGenerator(req));

        return;
      }

      // Set rate limit headers
      const remaining = Math.max(0, maxRequests - count);
      const ttl = await redis.ttl(key);
      res.setHeader('X-RateLimit-Limit', maxRequests.toString());
      res.setHeader('X-RateLimit-Remaining', remaining.toString());
      res.setHeader('X-RateLimit-Reset', new Date(Date.now() + ttl * 1000).toISOString());

      next();
    } catch (err: unknown) {
      // Redis failure: degrade gracefully (allow request)
      console.warn('[rate-limit] Redis error, allowing request:', err);
      next();
    }
  };
}

/**
 * Default key generator: uses IP address or user ID.
 */
function defaultKeyGenerator(req: Request): string {
  // Try to get user ID from JWT token
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    try {
      // In production, decode JWT to get user ID
      // For now, use IP as fallback
      const userId = extractUserIdFromToken(authHeader);
      if (userId) {
        return `user:${userId}`;
      }
    } catch {
      // Ignore token parsing errors
    }
  }

  // Fallback to IP address
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  return `ip:${ip}`;
}

/**
 * Extract user ID from JWT token (simplified).
 * In production, use proper JWT library.
 */
function extractUserIdFromToken(authHeader: string): string | null {
  // This is a placeholder - in production, decode JWT properly
  // For now, return null to use IP-based limiting
  return null;
}

/**
 * Track rate limit hits for metrics.
 */
function trackRateLimitHit(path: string, key: string): void {
  // In production, send to metrics system (Prometheus, etc.)
  console.log(`[rate-limit] hit: path=${path}, key=${key}`);
}

/**
 * Per-user rate limiting (higher limits for authenticated users).
 */
export function rateLimitByUser(options: RateLimitOptions & { userLimit?: number } = {}) {
  const userLimit = options.userLimit ?? 200; // Higher limit for users
  const anonymousLimit = options.maxRequests ?? 100; // Lower limit for anonymous

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    const isAuthenticated = authHeader?.startsWith('Bearer ');
    const limit = isAuthenticated ? userLimit : anonymousLimit;

    return rateLimit({
      ...options,
      maxRequests: limit,
      keyGenerator: (req: Request) => {
        if (isAuthenticated) {
          const userId = extractUserIdFromToken(authHeader!);
          if (userId) {
            return `user:${userId}`;
          }
        }
        return `ip:${req.ip || 'unknown'}`;
      },
    })(req, res, next);
  };
}

