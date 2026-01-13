/**
 * Minimal Jaeger tracing integration
 * Uses OpenTelemetry-compatible trace context propagation
 * 
 * For production, consider using @opentelemetry/sdk-trace-node
 * This is a minimal implementation for interview/demo purposes
 */

import type { TraceRequest } from './trace';

export interface Span {
  traceId: string;
  spanId: string;
  operationName: string;
  startTime: number;
  tags?: Record<string, string | number | boolean>;
  logs?: Array<{ timestamp: number; fields: Record<string, string> }>;
  finish(): void;
}

const activeSpans = new Map<string, Span>();

/**
 * Create a new span for distributed tracing
 */
export function startSpan(
  req: TraceRequest,
  operationName: string,
  tags?: Record<string, string | number | boolean>,
): Span {
  const traceId = req.traceId;
  const spanId = generateSpanId();
  const startTime = Date.now() * 1000; // microseconds

  const span: Span = {
    traceId,
    spanId,
    operationName,
    startTime,
    tags: { ...tags, 'service.name': getServiceName(req) },
    logs: [],
    finish() {
      const duration = Date.now() * 1000 - startTime;
      sendSpanToJaeger({
        traceId,
        spanId,
        operationName,
        startTime,
        duration,
        tags: this.tags || {},
        logs: this.logs || [],
      });
      activeSpans.delete(spanId);
    },
  };

  activeSpans.set(spanId, span);
  return span;
}

/**
 * Add a log entry to a span
 */
export function logSpan(span: Span, message: string, fields?: Record<string, string>): void {
  if (span.logs) {
    span.logs.push({
      timestamp: Date.now() * 1000,
      fields: { ...fields, event: message },
    });
  }
}

/**
 * Get service name from request context (if available)
 */
function getServiceName(req: TraceRequest): string {
  // Try to infer from request path or use default
  const url = (req as unknown as { url?: string }).url || '';
  if (url.includes('/products')) return 'product-service';
  if (url.includes('/orders')) return 'order-service';
  if (url.includes('/inventory')) return 'inventory-service';
  if (url.includes('/payment')) return 'payment-service';
  if (url.includes('/auth')) return 'auth-service';
  return 'unknown-service';
}

/**
 * Generate a random span ID (16 hex chars)
 */
function generateSpanId(): string {
  return Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
}

/**
 * Convert UUID to hex string (remove dashes, pad to 32 chars)
 */
function uuidToHex(uuid: string): string {
  return uuid.replace(/-/g, '').padStart(32, '0');
}

/**
 * Send span to Jaeger via HTTP (minimal implementation)
 * In production, use Jaeger Thrift/UDP or OpenTelemetry Collector
 */
async function sendSpanToJaeger(span: {
  traceId: string;
  spanId: string;
  operationName: string;
  startTime: number;
  duration: number;
  tags: Record<string, string | number | boolean>;
  logs: Array<{ timestamp: number; fields: Record<string, string> }>;
}): Promise<void> {
  const jaegerUrl = process.env.JAEGER_ENDPOINT || 'http://jaeger:14268/api/traces';
  
  // Convert UUID trace ID to hex (remove dashes, ensure 32 hex chars)
  const traceHex = uuidToHex(span.traceId);
  const spanHex = span.spanId.padStart(16, '0');
  
  const jaegerSpan = {
    traceID: traceHex,
    spanID: spanHex,
    operationName: span.operationName,
    startTime: span.startTime,
    duration: span.duration,
    tags: Object.entries(span.tags).map(([key, value]) => ({
      key,
      value: String(value),
      valueType: typeof value === 'number' ? 'float64' : 'string',
    })),
    logs: span.logs.map((log) => ({
      timestamp: log.timestamp,
      fields: Object.entries(log.fields).map(([key, value]) => ({
        key,
        value: String(value),
        valueType: 'string',
      })),
    })),
  };

  try {
    // Only send if Jaeger endpoint is configured
    if (process.env.JAEGER_ENABLED === 'true' || process.env.JAEGER_ENDPOINT) {
      await fetch(jaegerUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spans: [jaegerSpan] }),
      }).catch(() => {
        // Silently fail if Jaeger is not available (for local dev)
      });
    }
  } catch {
    // Ignore errors - tracing should not break the app
  }
}

/**
 * Express middleware to automatically create spans for HTTP requests
 */
export function jaegerMiddleware(serviceName: string) {
  return (req: TraceRequest, _res: unknown, next: () => void): void => {
    const span = startSpan(req, `${req.method || 'UNKNOWN'} ${req.url || '/'}`, {
      'http.method': req.method || 'UNKNOWN',
      'http.url': req.url || '/',
      'service.name': serviceName,
    });

    // Store span in request for later use
    (req as TraceRequest & { span?: Span }).span = span;

    // Auto-finish span when response finishes
    (_res as { once?: (ev: string, cb: () => void) => void }).once?.('finish', () => {
      span.finish();
    });

    next();
  };
}

