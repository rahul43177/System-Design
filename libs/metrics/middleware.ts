import type { NextFunction, Request, Response } from 'express';
import { inc, observe, exportPrometheus } from './metrics';

export function metricsMiddleware(service: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const method = (req as unknown as { method?: string }).method ?? 'UNKNOWN';
    const startTime = Date.now();
    
    inc('http_requests_total', { service, method });

    (res as unknown as { once?: (ev: string, cb: () => void) => void }).once?.('finish', () => {
      const status = (res as unknown as { statusCode?: number }).statusCode ?? 0;
      const duration = (Date.now() - startTime) / 1000; // seconds
      
      inc('http_responses_total', { service, status: String(status) });
      observe('http_request_duration_seconds', { service, method, status: String(status) }, duration);
    });

    next();
  };
}

/**
 * Prometheus metrics endpoint handler
 * Returns metrics in Prometheus text format
 */
export function metricsHandler(_req: Request, res: Response): void {
  res.setHeader('Content-Type', 'text/plain; version=0.0.4');
  res.send(exportPrometheus());
}



