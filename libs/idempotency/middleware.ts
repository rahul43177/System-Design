import type { NextFunction, Request, Response } from 'express';
import { redis } from '../redis/redisClient';

type IdempotencyStoredResponse = {
  status: number;
  body: unknown;
  contentType?: string;
};

export type IdempotencyOptions = {
  /**
   * Defaults to "Idempotency-Key"
   */
  headerName?: string;

  /**
   * Redis key prefix for stored responses.
   * Defaults to "idem:"
   */
  keyPrefix?: string;

  /**
   * TTL for stored responses in Redis.
   * Defaults to 24 hours.
   */
  ttlSeconds?: number;

  /**
   * Methods considered idempotent-protected.
   * Defaults to POST/PUT/PATCH/DELETE.
   */
  methods?: readonly string[];

  /**
   * How long a follower request should wait (poll) for the leader to finish.
   * Defaults to 2000ms.
   */
  waitForLeaderMs?: number;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getHeader(req: Request, name: string): string | null {
  const raw = (req as unknown as { headers?: Record<string, unknown> }).headers?.[name.toLowerCase()];
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0];
  return null;
}

function safeParseStored(value: string): IdempotencyStoredResponse | null {
  try {
    return JSON.parse(value) as IdempotencyStoredResponse;
  } catch {
    return null;
  }
}

async function getStoredResponse(key: string): Promise<IdempotencyStoredResponse | null> {
  try {
    const value = await redis.get(key);
    if (!value) return null;
    return safeParseStored(value);
  } catch (err: unknown) {
    // If Redis is down, idempotency degrades (documented risk).
    console.warn(`[idempotency] redis get failed for key="${key}"`, err);
    return null;
  }
}

async function setStoredResponse(key: string, ttlSeconds: number, stored: IdempotencyStoredResponse): Promise<void> {
  try {
    await redis.set(key, JSON.stringify(stored), 'EX', ttlSeconds);
  } catch (err: unknown) {
    console.warn(`[idempotency] redis set failed for key="${key}"`, err);
  }
}

async function tryAcquireLock(lockKey: string, ttlSeconds: number): Promise<boolean> {
  // Prefer Redis SET NX EX to ensure only one leader executes the handler.
  try {
    // ioredis supports: SET key value 'NX' 'EX' seconds
    const result = await (redis as unknown as { set: (...args: unknown[]) => Promise<unknown> }).set(
      lockKey,
      '1',
      'NX',
      'EX',
      ttlSeconds,
    );
    return result === 'OK';
  } catch (err: unknown) {
    console.warn(`[idempotency] redis lock set failed for key="${lockKey}"`, err);
    return false;
  }
}

async function releaseLock(lockKey: string): Promise<void> {
  try {
    await redis.del(lockKey);
  } catch (err: unknown) {
    console.warn(`[idempotency] redis lock del failed for key="${lockKey}"`, err);
  }
}

/**
 * Redis-backed idempotency middleware (production pattern):
 * - Requires `Idempotency-Key` header
 * - Stores full response (status + body) in Redis with TTL
 * - Concurrent duplicates: one becomes leader, others wait and reuse stored response
 */
export function idempotency(options: IdempotencyOptions = {}) {
  const headerName = options.headerName ?? 'Idempotency-Key';
  const keyPrefix = options.keyPrefix ?? 'idem:';
  const ttlSeconds = options.ttlSeconds ?? 60 * 60 * 24; // 24h
  const methods = options.methods ?? (['POST', 'PUT', 'PATCH', 'DELETE'] as const);
  const waitForLeaderMs = options.waitForLeaderMs ?? 2_000;

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!methods.includes((req as unknown as { method?: string }).method ?? '')) return next();

    const key = getHeader(req, headerName);
    if (!key) return next(); // missing key => treated as non-idempotent

    const respKey = `${keyPrefix}${key}`;
    const lockKey = `${keyPrefix}lock:${key}`;

    const existing = await getStoredResponse(respKey);
    if (existing) {
      if (existing.contentType) {
        (res as unknown as { setHeader?: (k: string, v: string) => void }).setHeader?.(
          'content-type',
          existing.contentType,
        );
      }
      res.status(existing.status).json(existing.body);
      return;
    }

    // Attempt to become the leader for this key.
    const isLeader = await tryAcquireLock(lockKey, Math.max(5, Math.min(ttlSeconds, 30)));
    if (!isLeader) {
      const deadline = Date.now() + waitForLeaderMs;
      while (Date.now() < deadline) {
        const ready = await getStoredResponse(respKey);
        if (ready) {
          if (ready.contentType) {
            (res as unknown as { setHeader?: (k: string, v: string) => void }).setHeader?.(
              'content-type',
              ready.contentType,
            );
          }
          res.status(ready.status).json(ready.body);
          return;
        }
        await sleep(50);
      }

      // Still not ready: follower should retry with the same idempotency key.
      res.status(409).json({ error: 'idempotency_in_progress' });
      return;
    }

    // Leader: capture response and store it.
    let capturedBody: unknown = undefined;
    const originalJson = (res as unknown as { json?: (b: unknown) => Response }).json?.bind(res);
    const originalSend = (res as unknown as { send?: (b?: unknown) => Response }).send?.bind(res);

    if (originalJson) {
      (res as unknown as { json: (b: unknown) => Response }).json = (body: unknown) => {
        capturedBody = body;
        return originalJson(body);
      };
    }

    if (originalSend) {
      (res as unknown as { send: (b?: unknown) => Response }).send = (body?: unknown) => {
        capturedBody = body;
        return originalSend(body);
      };
    }

    const finalize = async (): Promise<void> => {
      // Only store “final” responses; avoid caching server errors by default.
      const statusCode = (res as unknown as { statusCode?: number }).statusCode ?? 200;
      if (statusCode < 500) {
        const contentType =
          (res as unknown as { getHeader?: (k: string) => unknown }).getHeader?.('content-type') as
            | string
            | undefined;
        await setStoredResponse(respKey, ttlSeconds, {
          status: statusCode,
          body: capturedBody,
          ...(contentType ? { contentType } : {}),
        });
      }
      await releaseLock(lockKey);
    };

    // Ensure we always release lock.
    (res as unknown as { once?: (ev: string, cb: () => void) => void }).once?.('finish', () => {
      void finalize();
    });
    (res as unknown as { once?: (ev: string, cb: () => void) => void }).once?.('close', () => {
      void releaseLock(lockKey);
    });

    next();
  };
}