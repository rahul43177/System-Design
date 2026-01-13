import { randomUUID } from 'crypto';
import type { PgClientLike } from '../db/postgres';

export type OutboxEvent = {
  id: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  routingKey: string;
  payload: unknown;
};

export async function insertOutboxEvent(
  tx: PgClientLike,
  event: Omit<OutboxEvent, 'id'> & { id?: string },
): Promise<OutboxEvent> {
  const id = event.id ?? randomUUID();
  const row: OutboxEvent = {
    id,
    aggregateType: event.aggregateType,
    aggregateId: event.aggregateId,
    eventType: event.eventType,
    routingKey: event.routingKey,
    payload: event.payload,
  };

  await tx.query(
    `
    INSERT INTO outbox (id, aggregate_type, aggregate_id, event_type, routing_key, payload)
    VALUES ($1, $2, $3, $4, $5, $6::jsonb)
  `,
    [row.id, row.aggregateType, row.aggregateId, row.eventType, row.routingKey, JSON.stringify(row.payload)],
  );

  return row;
}