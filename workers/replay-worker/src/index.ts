import { ensureDbSchema } from '../../../libs/db/schema';
import { getPgPool, withTx } from '../../../libs/db/postgres';
import { applyProjection, type OrderEvent } from '../../../libs/cqrs/applyProjection';

type EventStoreRow = {
  id: string;
  eventType: string;
  aggregateId: string;
  payload: any;
};

async function loadAllOrderEvents(): Promise<EventStoreRow[]> {
  const db = getPgPool();
  const result = await db.query(
    `
    SELECT id, event_type, aggregate_id, payload
    FROM event_store
    WHERE aggregate_type = $1
    ORDER BY aggregate_id ASC, version ASC
  `,
    ['order'],
  );
  return result.rows.map((r: any) => ({
    id: String(r.id),
    eventType: String(r.event_type),
    aggregateId: String(r.aggregate_id),
    payload: r.payload,
  }));
}

function toOrderEvent(row: EventStoreRow): OrderEvent | null {
  if (row.eventType === 'order.created') {
    return {
      eventId: row.id,
      type: 'order.created',
      payload: {
        orderId: String(row.payload.orderId),
        productId: String(row.payload.productId),
        quantity: Number(row.payload.quantity),
        createdAt: String(row.payload.createdAt ?? new Date().toISOString()),
      },
    };
  }
  if (row.eventType === 'order.confirmed') {
    return {
      eventId: row.id,
      type: 'order.confirmed',
      payload: {
        orderId: String(row.payload.orderId),
        reservationId: row.payload.reservationId ? String(row.payload.reservationId) : undefined,
        paymentId: row.payload.paymentId ? String(row.payload.paymentId) : undefined,
      },
    };
  }
  if (row.eventType === 'order.failed') {
    return {
      eventId: row.id,
      type: 'order.failed',
      payload: { orderId: String(row.payload.orderId) },
    };
  }
  return null;
}

(async () => {
  await ensureDbSchema();

  console.log('[replay-worker] starting replay from event_store → order_read_model');

  const events = await loadAllOrderEvents();

  await withTx(async (tx) => {
    // wipe read model + processed markers so replay is deterministic
    await tx.query('TRUNCATE TABLE order_read_model');
    await tx.query('TRUNCATE TABLE projection_processed_events');

    for (const row of events) {
      const ev = toOrderEvent(row);
      if (!ev) continue;
      await applyProjection(ev, tx);
    }
  });

  console.log(`[replay-worker] done. replayed ${events.length} stored events`);
})();



