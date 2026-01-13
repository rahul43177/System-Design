import { randomUUID } from 'crypto';
import type { PgClientLike } from '../db/postgres';
import type { OrderEventRecord } from './orderAggregate';

export type AppendEventInput = {
  id?: string;
  aggregateType: 'order';
  aggregateId: string;
  expectedVersion: number;
  eventType: OrderEventRecord['eventType'];
  payload: unknown;
};

export async function loadOrderEvents(aggregateId: string, db: PgClientLike): Promise<OrderEventRecord[]> {
  const result = await db.query(
    `
    SELECT id, aggregate_type, aggregate_id, version, event_type, payload, created_at
    FROM event_store
    WHERE aggregate_type = $1 AND aggregate_id = $2
    ORDER BY version ASC
  `,
    ['order', aggregateId],
  );

  return result.rows.map((r: any) => ({
    id: String(r.id),
    aggregateType: 'order',
    aggregateId: String(r.aggregate_id),
    version: Number(r.version),
    eventType: String(r.event_type) as OrderEventRecord['eventType'],
    payload: r.payload,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function getCurrentOrderVersionForUpdate(tx: PgClientLike, aggregateId: string): Promise<number> {
  // Lock existing stream rows (prevents concurrent appends from "losing" updates).
  // Use a subquery to lock rows first, then get MAX version
  const result = await tx.query(
    `
    SELECT COALESCE(MAX(version), 0) AS v
    FROM (
      SELECT version
      FROM event_store
      WHERE aggregate_type = $1 AND aggregate_id = $2
      FOR UPDATE
    ) locked_rows
  `,
    ['order', aggregateId],
  );
  const v = result.rows[0]?.v;
  return typeof v === 'number' ? v : Number(v ?? 0);
}

export async function appendEvent(tx: PgClientLike, input: AppendEventInput): Promise<OrderEventRecord> {
  const eventId = input.id ?? randomUUID();
  const nextVersion = input.expectedVersion + 1;

  // Optimistic locking: unique(aggregate_type, aggregate_id, version) enforces correctness.
  await tx.query(
    `
    INSERT INTO event_store (id, aggregate_type, aggregate_id, version, event_type, payload)
    VALUES ($1, $2, $3, $4, $5, $6::jsonb)
  `,
    [eventId, input.aggregateType, input.aggregateId, nextVersion, input.eventType, JSON.stringify(input.payload)],
  );

  return {
    id: eventId,
    aggregateType: input.aggregateType,
    aggregateId: input.aggregateId,
    version: nextVersion,
    eventType: input.eventType,
    payload: input.payload as any,
    createdAt: new Date().toISOString(),
  };
}



