import pg from 'pg';

export type PgClientLike = {
  query: (text: string, params?: readonly unknown[]) => Promise<{ rows: any[] }>;
  release?: () => void;
};

export type PgPoolLike = {
  connect: () => Promise<PgClientLike>;
  query: (text: string, params?: readonly unknown[]) => Promise<{ rows: any[] }>;
};

const databaseUrl =
  process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/appdb';

let pool: PgPoolLike | null = null;

export function getPgPool(): PgPoolLike {
  if (!pool) {
    const { Pool } = pg as unknown as { Pool: new (opts: { connectionString: string }) => PgPoolLike };
    pool = new Pool({ connectionString: databaseUrl });
  }
  return pool;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Prefer retry-tolerant startup over brittle "wait-for" scripts.
 * This blocks until Postgres is reachable (or the timeout elapses).
 */
export async function waitForPostgres(opts?: { timeoutMs?: number; intervalMs?: number }): Promise<void> {
  const timeoutMs = opts?.timeoutMs ?? 60_000;
  const intervalMs = opts?.intervalMs ?? 1_000;
  const start = Date.now();
  const db = getPgPool();

  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      await db.query('SELECT 1');
      return;
    } catch (err: unknown) {
      if (Date.now() - start >= timeoutMs) {
        throw err instanceof Error ? err : new Error('postgres_not_ready');
      }
      await sleep(intervalMs);
    }
  }
}

export async function withTx<T>(fn: (c: PgClientLike) => Promise<T>): Promise<T> {
  const p = getPgPool();
  const c = await p.connect();
  try {
    await c.query('BEGIN');
    const result = await fn(c);
    await c.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await c.query('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    throw err;
  } finally {
    c.release?.();
  }
}



