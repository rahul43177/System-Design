import type { PgClientLike } from '../db/postgres';

export type OrderEvent =
  | {
      eventId: string;
      type: 'order.created';
      payload: { orderId: string; productId: string; quantity: number; createdAt: string };
    }
  | {
      eventId: string;
      type: 'order.confirmed';
      payload: { orderId: string; reservationId?: string; paymentId?: string };
    }
  | {
      eventId: string;
      type: 'order.failed';
      payload: { orderId: string };
    };

async function tryMarkProcessed(tx: PgClientLike, eventId: string): Promise<boolean> {
  const result = await tx.query(
    `
    INSERT INTO projection_processed_events (event_id)
    VALUES ($1)
    ON CONFLICT DO NOTHING
    RETURNING event_id
  `,
    [eventId],
  );
  return result.rows.length > 0;
}

export async function applyProjection(event: OrderEvent, tx: PgClientLike): Promise<void> {
  const shouldApply = await tryMarkProcessed(tx, event.eventId);
  if (!shouldApply) return; // duplicate delivery / safe replay

  if (event.type === 'order.created') {
    const { orderId, productId, quantity, createdAt } = event.payload;
    await tx.query(
      `
      INSERT INTO order_read_model (order_id, product_id, quantity, status, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5::timestamptz, NOW())
      ON CONFLICT (order_id) DO UPDATE SET
        product_id = EXCLUDED.product_id,
        quantity = EXCLUDED.quantity,
        status = EXCLUDED.status,
        updated_at = NOW()
    `,
      [orderId, productId, quantity, 'CREATED', createdAt],
    );
    return;
  }

  if (event.type === 'order.confirmed') {
    const { orderId, reservationId, paymentId } = event.payload;
    await tx.query(
      `
      UPDATE order_read_model
      SET status = $2,
          reservation_id = COALESCE($3, reservation_id),
          payment_id = COALESCE($4, payment_id),
          updated_at = NOW()
      WHERE order_id = $1
    `,
      [orderId, 'CONFIRMED', reservationId ?? null, paymentId ?? null],
    );
    return;
  }

  if (event.type === 'order.failed') {
    const { orderId } = event.payload;
    await tx.query(
      `
      UPDATE order_read_model
      SET status = $2, updated_at = NOW()
      WHERE order_id = $1
    `,
      [orderId, 'FAILED'],
    );
    return;
  }
}


