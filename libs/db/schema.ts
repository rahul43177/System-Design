import { getPgPool } from './postgres';

export async function ensureDbSchema(): Promise<void> {
  const db = getPgPool();

  await db.query(`
    CREATE EXTENSION IF NOT EXISTS "pgcrypto";
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id UUID PRIMARY KEY,
      product_id UUID NOT NULL,
      quantity INTEGER NOT NULL,
      status TEXT NOT NULL,
      reservation_id UUID,
      payment_id UUID,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS outbox (
      id UUID PRIMARY KEY,
      aggregate_type TEXT NOT NULL,
      aggregate_id UUID NOT NULL,
      event_type TEXT NOT NULL,
      routing_key TEXT NOT NULL,
      payload JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      processed_at TIMESTAMPTZ,
      attempts INTEGER NOT NULL DEFAULT 0
    );
  `);

  await db.query(`CREATE INDEX IF NOT EXISTS outbox_unprocessed_idx ON outbox(processed_at) WHERE processed_at IS NULL;`);

  // CQRS read model (optimized for reads; maintained asynchronously by projection worker)
  await db.query(`
    CREATE TABLE IF NOT EXISTS order_read_model (
      order_id UUID PRIMARY KEY,
      product_id UUID NOT NULL,
      quantity INTEGER NOT NULL,
      status TEXT NOT NULL,
      reservation_id UUID,
      payment_id UUID,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    );
  `);

  // Idempotency for projections (safe reprocessing + duplicate event delivery)
  await db.query(`
    CREATE TABLE IF NOT EXISTS projection_processed_events (
      event_id UUID PRIMARY KEY,
      processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Selective Event Sourcing: append-only event store for critical aggregates (orders)
  await db.query(`
    CREATE TABLE IF NOT EXISTS event_store (
      id UUID PRIMARY KEY,
      aggregate_type TEXT NOT NULL,
      aggregate_id UUID NOT NULL,
      version INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      payload JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (aggregate_type, aggregate_id, version)
    );
  `);

  await db.query(
    `CREATE INDEX IF NOT EXISTS event_store_aggregate_idx ON event_store(aggregate_type, aggregate_id, version);`,
  );

  // Message processing retry tracking (durable retry count)
  await db.query(`
    CREATE TABLE IF NOT EXISTS message_retry_tracking (
      event_id TEXT PRIMARY KEY,
      retry_count INTEGER NOT NULL DEFAULT 0,
      last_retry_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  
  await db.query(`
    CREATE TABLE IF NOT EXISTS products (
      id UUID PRIMARY KEY,
      name TEXT NOT NULL,
      price_cents INTEGER NOT NULL,
      stock INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}


