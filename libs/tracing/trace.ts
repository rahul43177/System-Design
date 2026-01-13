import { randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';

export type TraceRequest = Request & { traceId: string };

/**
 * Middleware to extract or generate trace ID from headers
 * Propagates trace ID via x-trace-id header
 */
export function withTrace(req: Request, _res: Response, next: NextFunction): void {
  const incoming =
    (req as unknown as { headers?: Record<string, string | string[] | undefined> }).headers?.['x-trace-id'];
  const traceId =
    typeof incoming === 'string' && incoming.length > 0
      ? incoming
      : Array.isArray(incoming) && typeof incoming[0] === 'string' && incoming[0].length > 0
        ? incoming[0]
        : randomUUID();

  (req as TraceRequest).traceId = traceId;
  ( _res as unknown as { setHeader?: (k: string, v: string) => void }).setHeader?.('x-trace-id', traceId);
  next();
}