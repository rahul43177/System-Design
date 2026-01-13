import { getTimeout } from '../config/config';

/**
 * HTTP request timeout wrapper.
 *
 * Example:
 * ```ts
 * const response = await fetchWithTimeout('/api/orders', {
 *   method: 'GET',
 *   headers: { 'Authorization': 'Bearer token' }
 * }, 5000);
 * ```
 */
export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs?: number,
): Promise<Response> {
  const timeout = timeoutMs ?? getTimeout('http');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(input, {
      ...init,
      signal: controller.signal,
    });
    return response;
  } catch (error: unknown) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`Request timeout after ${timeout}ms`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Promise timeout wrapper.
 *
 * Example:
 * ```ts
 * const result = await withTimeout(
 *   slowOperation(),
 *   5000,
 *   'Operation timed out'
 * );
 * ```
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  errorMessage?: string,
): Promise<T> {
  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => {
      reject(new Error(errorMessage || `Operation timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]);
}

/**
 * Database query timeout configuration.
 *
 * Example:
 * ```ts
 * const pool = createPoolWithTimeout({
 *   host: 'localhost',
 *   database: 'appdb',
 *   statement_timeout: 3000
 * });
 * ```
 */
export function createPoolWithTimeout(options: {
  host: string;
  database: string;
  user: string;
  password: string;
  statementTimeout?: number;
}): { statementTimeout: number } {
  const timeout = options.statementTimeout ?? getTimeout('database');
  return {
    statementTimeout: timeout,
  };
}

/**
 * Queue consumer prefetch (backpressure control).
 *
 * Example:
 * ```ts
 * channel.prefetch(prefetchCount()); // Process max N messages concurrently
 * ```
 */
export function prefetchCount(): number {
  return Number(process.env.QUEUE_PREFETCH_COUNT) || 10;
}

