import type { TraceRequest } from './trace';
import { startSpan, logSpan } from './jaeger';

/**
 * Fetch with trace ID propagation and span creation
 */
export async function fetchWithTrace(
  req: TraceRequest,
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : String(input);
  const method = init.method || 'GET';
  
  const span = startSpan(req, `http.${method.toLowerCase()}`, {
    'http.method': method,
    'http.url': url,
    'span.kind': 'client',
  });

  const headers = new Headers(init.headers);
  headers.set('x-trace-id', req.traceId);

  try {
    const response = await fetch(input, { ...init, headers });
    logSpan(span, 'http.response', {
      'http.status_code': String(response.status),
    });
    span.finish();
    return response;
  } catch (error) {
    logSpan(span, 'http.error', {
      error: error instanceof Error ? error.message : String(error),
    });
    span.finish();
    throw error;
  }
}



