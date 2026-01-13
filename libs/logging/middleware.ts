import type { NextFunction, Request, Response } from 'express';
import type { TraceRequest } from '../tracing/trace';
import { createLogger, type Logger } from './logger';

export type RequestWithLogger = Request & { logger: Logger };

export function loggingMiddleware(service: string) {
  const base = createLogger({ service });

  return (req: Request, res: Response, next: NextFunction): void => {
    const traceId = (req as TraceRequest).traceId;
    (req as RequestWithLogger).logger = base.child({ traceId });

    const start = Date.now();
    (res as unknown as { once?: (ev: string, cb: () => void) => void }).once?.('finish', () => {
      const ms = Date.now() - start;
      (req as RequestWithLogger).logger.info(
        {
          method: (req as unknown as { method?: string }).method,
          path: (req as unknown as { url?: string }).url,
          status: (res as unknown as { statusCode?: number }).statusCode,
          durationMs: ms,
        },
        'request',
      );
    });

    next();
  };
}



