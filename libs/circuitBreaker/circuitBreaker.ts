import { redis } from '../redis/redisClient';

export type CircuitBreakerState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export type CircuitBreakerOptions = {
  /**
   * Number of failures before opening circuit.
   * Defaults to 5.
   */
  failureThreshold?: number;

  /**
   * Time in milliseconds before attempting recovery (half-open).
   * Defaults to 30000 (30 seconds).
   */
  timeout?: number;

  /**
   * Time in milliseconds to wait before closing circuit after success in half-open.
   * Defaults to 0 (immediate).
   */
  successThreshold?: number;

  /**
   * Redis key prefix for storing circuit state.
   * Defaults to "circuit:".
   */
  keyPrefix?: string;
};

type CircuitState = {
  state: CircuitBreakerState;
  failures: number;
  lastFailureTime: number;
  successCount: number;
};

/**
 * Circuit Breaker pattern implementation (Redis-backed for distributed systems).
 *
 * States:
 * - CLOSED: Normal operation, requests pass through
 * - OPEN: Failing fast, no requests pass through
 * - HALF_OPEN: Testing recovery, limited requests pass through
 *
 * Example:
 * ```ts
 * const breaker = new CircuitBreaker('payment-service', {
 *   failureThreshold: 5,
 *   timeout: 30000
 * });
 *
 * try {
 *   const result = await breaker.call(() => paymentService.charge(amount));
 * } catch (error) {
 *   if (error.message === 'Circuit breaker is OPEN') {
 *     // Handle circuit open
 *   }
 * }
 * ```
 */
export class CircuitBreaker {
  private readonly name: string;
  private readonly failureThreshold: number;
  private readonly timeout: number;
  private readonly successThreshold: number;
  private readonly keyPrefix: string;
  private readonly stateKey: string;
  private readonly failuresKey: string;

  constructor(name: string, options: CircuitBreakerOptions = {}) {
    this.name = name;
    this.failureThreshold = options.failureThreshold ?? 5;
    this.timeout = options.timeout ?? 30000;
    this.successThreshold = options.successThreshold ?? 0;
    this.keyPrefix = options.keyPrefix ?? 'circuit:';
    this.stateKey = `${this.keyPrefix}${name}:state`;
    this.failuresKey = `${this.keyPrefix}${name}:failures`;
  }

  /**
   * Execute function with circuit breaker protection.
   */
  async call<T>(fn: () => Promise<T>): Promise<T> {
    const state = await this.getState();

    // Check if circuit is open
    if (state.state === 'OPEN') {
      const timeSinceLastFailure = Date.now() - state.lastFailureTime;
      if (timeSinceLastFailure >= this.timeout) {
        // Transition to half-open
        await this.setState('HALF_OPEN', 0, Date.now());
      } else {
        throw new Error(`Circuit breaker is OPEN for ${this.name}`);
      }
    }

    // Execute function
    try {
      const result = await fn();
      await this.onSuccess();
      return result;
    } catch (error) {
      await this.onFailure();
      throw error;
    }
  }

  /**
   * Get current circuit state.
   */
  async getState(): Promise<CircuitState> {
    try {
      const stateStr = await redis.get(this.stateKey);
      const failuresStr = await redis.get(this.failuresKey);
      const lastFailureStr = await redis.get(`${this.keyPrefix}${this.name}:lastFailure`);

      if (stateStr && failuresStr) {
        return {
          state: stateStr as CircuitBreakerState,
          failures: Number(failuresStr),
          lastFailureTime: lastFailureStr ? Number(lastFailureStr) : 0,
          successCount: 0,
        };
      }
    } catch (err) {
      console.warn(`[circuit-breaker] Redis error for ${this.name}:`, err);
    }

    // Default: CLOSED state
    return {
      state: 'CLOSED',
      failures: 0,
      lastFailureTime: 0,
      successCount: 0,
    };
  }

  /**
   * Handle successful call.
   */
  private async onSuccess(): Promise<void> {
    const state = await this.getState();

    if (state.state === 'HALF_OPEN') {
      // Success in half-open: close circuit
      await this.setState('CLOSED', 0, 0);
      console.log(`[circuit-breaker] ${this.name} CLOSED (recovered)`);
      trackCircuitStateChange(this.name, 'CLOSED');
    } else {
      // Reset failure count on success
      await redis.set(this.failuresKey, '0', 'EX', Math.ceil(this.timeout / 1000));
    }
  }

  /**
   * Handle failed call.
   */
  private async onFailure(): Promise<void> {
    const state = await this.getState();
    const newFailures = state.failures + 1;
    const now = Date.now();

    await redis.set(this.failuresKey, String(newFailures), 'EX', Math.ceil(this.timeout / 1000));
    await redis.set(`${this.keyPrefix}${this.name}:lastFailure`, String(now), 'EX', Math.ceil(this.timeout / 1000));

    if (state.state === 'HALF_OPEN') {
      // Failure in half-open: open circuit again
      await this.setState('OPEN', newFailures, now);
      console.log(`[circuit-breaker] ${this.name} OPEN (half-open failed)`);
      trackCircuitStateChange(this.name, 'OPEN');
    } else if (newFailures >= this.failureThreshold) {
      // Threshold reached: open circuit
      await this.setState('OPEN', newFailures, now);
      console.log(`[circuit-breaker] ${this.name} OPEN (failures: ${newFailures})`);
      trackCircuitStateChange(this.name, 'OPEN');
    }
  }

  /**
   * Set circuit state.
   */
  private async setState(
    newState: CircuitBreakerState,
    failures: number,
    lastFailureTime: number,
  ): Promise<void> {
    const ttl = Math.ceil(this.timeout / 1000);
    try {
      await redis.set(this.stateKey, newState, 'EX', ttl);
      await redis.set(this.failuresKey, String(failures), 'EX', ttl);
      await redis.set(`${this.keyPrefix}${this.name}:lastFailure`, String(lastFailureTime), 'EX', ttl);
    } catch (err) {
      console.warn(`[circuit-breaker] Redis error setting state for ${this.name}:`, err);
    }
  }

  /**
   * Manually reset circuit (for testing/admin).
   */
  async reset(): Promise<void> {
    await this.setState('CLOSED', 0, 0);
    console.log(`[circuit-breaker] ${this.name} manually reset`);
  }
}

/**
 * Track circuit state changes for metrics.
 */
function trackCircuitStateChange(name: string, state: CircuitBreakerState): void {
  // In production, send to metrics system
  console.log(`[circuit-breaker] metrics: ${name} -> ${state}`);
}

/**
 * Create circuit breaker for a service call.
 */
export function createCircuitBreaker(name: string, options?: CircuitBreakerOptions): CircuitBreaker {
  return new CircuitBreaker(name, options);
}

