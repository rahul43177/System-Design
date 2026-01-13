/**
 * Centralized configuration management.
 *
 * Loads configuration from environment variables with validation and defaults.
 * Supports .env file loading via dotenv (optional dependency).
 *
 * To use .env file:
 * 1. Install dotenv: npm install --save-dev dotenv
 * 2. Copy .env.example to .env: cp .env.example .env
 * 3. Update values in .env file
 *
 * In production, set environment variables directly (Docker, Kubernetes, etc.)
 */

// Load .env file if dotenv is available (for local development)
// This is optional - environment variables can be set directly
if (typeof process !== 'undefined') {
  try {
    // Use dynamic require for optional dotenv dependency
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const dotenv = (new Function('return require("dotenv")'))();
    dotenv.config();
  } catch {
    // dotenv not installed - environment variables must be set directly
    // This is fine for production deployments
  }
}

export type Config = {
  rateLimit: {
    windowMs: number;
    maxRequests: number;
    userLimit: number;
  };
  timeouts: {
    http: number;
    database: number;
    queue: number;
  };
  circuitBreaker: {
    failureThreshold: number;
    timeout: number;
  };
  features: {
    enableNewCheckout: boolean;
    enableRateLimiting: boolean;
    enableCircuitBreaker: boolean;
  };
  database: {
    url: string;
    poolSize: number;
    statementTimeout: number;
  };
  redis: {
    url: string;
  };
  rabbitmq: {
    url: string;
  };
};

let cachedConfig: Config | null = null;

/**
 * Get application configuration.
 * Validates required values and provides defaults.
 */
export function getConfig(): Config {
  if (cachedConfig) {
    return cachedConfig;
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required');
  }

  cachedConfig = {
    rateLimit: {
      windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 60000, // 1 minute
      maxRequests: Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 100,
      userLimit: Number(process.env.RATE_LIMIT_USER_LIMIT) || 200,
    },
    timeouts: {
      http: Number(process.env.HTTP_TIMEOUT_MS) || 5000, // 5 seconds
      database: Number(process.env.DATABASE_TIMEOUT_MS) || 3000, // 3 seconds
      queue: Number(process.env.QUEUE_TIMEOUT_MS) || 10000, // 10 seconds
    },
    circuitBreaker: {
      failureThreshold: Number(process.env.CIRCUIT_BREAKER_FAILURE_THRESHOLD) || 5,
      timeout: Number(process.env.CIRCUIT_BREAKER_TIMEOUT_MS) || 30000, // 30 seconds
    },
    features: {
      enableNewCheckout: process.env.ENABLE_NEW_CHECKOUT === 'true',
      enableRateLimiting: process.env.ENABLE_RATE_LIMITING !== 'false', // Default: enabled
      enableCircuitBreaker: process.env.ENABLE_CIRCUIT_BREAKER !== 'false', // Default: enabled
    },
    database: {
      url: databaseUrl,
      poolSize: Number(process.env.DATABASE_POOL_SIZE) || 10,
      statementTimeout: Number(process.env.DATABASE_STATEMENT_TIMEOUT_MS) || 3000,
    },
    redis: {
      url: process.env.REDIS_URL || 'redis://localhost:6379',
    },
    rabbitmq: {
      url: process.env.RABBITMQ_URL || 'amqp://localhost:5672',
    },
  };

  // Validate configuration
  validateConfig(cachedConfig);

  return cachedConfig;
}

/**
 * Validate configuration values.
 */
function validateConfig(config: Config): void {
  if (config.rateLimit.maxRequests <= 0) {
    throw new Error('RATE_LIMIT_MAX_REQUESTS must be positive');
  }

  if (config.rateLimit.windowMs <= 0) {
    throw new Error('RATE_LIMIT_WINDOW_MS must be positive');
  }

  if (config.timeouts.http <= 0) {
    throw new Error('HTTP_TIMEOUT_MS must be positive');
  }

  if (config.circuitBreaker.failureThreshold <= 0) {
    throw new Error('CIRCUIT_BREAKER_FAILURE_THRESHOLD must be positive');
  }

  if (config.database.poolSize <= 0) {
    throw new Error('DATABASE_POOL_SIZE must be positive');
  }
}

/**
 * Reload configuration (for runtime updates).
 */
export function reloadConfig(): void {
  cachedConfig = null;
  getConfig();
  console.log('[config] Configuration reloaded');
}

/**
 * Get feature flag value.
 */
export function isFeatureEnabled(feature: keyof Config['features']): boolean {
  return getConfig().features[feature];
}

/**
 * Get timeout configuration.
 */
export function getTimeout(type: keyof Config['timeouts']): number {
  return getConfig().timeouts[type];
}

