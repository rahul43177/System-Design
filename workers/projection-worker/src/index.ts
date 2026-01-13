import { ensureDbSchema } from '../../../libs/db/schema';
import { withTx, type PgClientLike } from '../../../libs/db/postgres';
import { applyProjection, type OrderEvent } from '../../../libs/cqrs/applyProjection';
import { getConfirmChannel } from '../../../libs/messaging/rabbitmq';
import {
  ensureOrderTopology,
  ORDER_QUEUE_PROJECTION,
  ORDER_QUEUE_PROJECTION_DLQ,
  ORDER_QUEUE_PROJECTION_RETRY,
} from '../../../libs/messaging/orderTopology';
import { trackMessageRetry, trackMessageDLQ } from '../../../libs/metrics/rabbitmq';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeJsonParse<T>(s: string): T | null {
  try {
    return JSON.parse(s) as T;
  } catch {
    return null;
  }
}

/**
 * Get retry count from database (durable) or fallback to headers (for backward compatibility)
 */
async function getRetryCount(tx: PgClientLike, eventId: string, msg: any): Promise<number> {
  const result = await tx.query(
    `SELECT retry_count FROM message_retry_tracking WHERE event_id = $1`,
    [eventId],
  );
  if (result.rows.length > 0) {
    return Number(result.rows[0].retry_count) || 0;
  }
  // Fallback to headers for backward compatibility
  const headers = (msg?.properties?.headers ?? {}) as Record<string, unknown>;
  const raw = headers['x-retries'];
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string') return Number(raw) || 0;
  return 0;
}

/**
 * Increment retry count in database (durable)
 */
async function incrementRetryCount(tx: PgClientLike, eventId: string): Promise<number> {
  await tx.query(
    `
    INSERT INTO message_retry_tracking (event_id, retry_count, last_retry_at)
    VALUES ($1, 1, NOW())
    ON CONFLICT (event_id) DO UPDATE SET
      retry_count = message_retry_tracking.retry_count + 1,
      last_retry_at = NOW()
    RETURNING retry_count
  `,
    [eventId],
  );
  const result = await tx.query(
    `SELECT retry_count FROM message_retry_tracking WHERE event_id = $1`,
    [eventId],
  );
  return Number(result.rows[0]?.retry_count) || 0;
}

function getEventId(msg: any): string {
  const headers = (msg?.properties?.headers ?? {}) as Record<string, unknown>;
  const headerId = headers['x-event-id'];
  if (typeof headerId === 'string' && headerId.length > 0) return headerId;
  const messageId = msg?.properties?.messageId;
  if (typeof messageId === 'string' && messageId.length > 0) return messageId;
  // fallback (still deterministic per delivery is not guaranteed, but fine for demo)
  return `no-id:${Date.now()}`;
}

(async () => {
  await ensureDbSchema();

  const ch = (await getConfirmChannel()) as unknown as {
    prefetch: (count: number) => Promise<void> | void;
    consume: (queue: string, onMessage: (msg: any) => void, options?: unknown) => Promise<unknown>;
    ack: (msg: any) => void;
    sendToQueue: (queue: string, content: unknown, options?: unknown) => boolean;
    waitForConfirms: () => Promise<void>;
    assertExchange: (name: string, type: string, options?: unknown) => Promise<unknown>;
    assertQueue: (name: string, options?: unknown) => Promise<unknown>;
    bindQueue: (queue: string, exchange: string, routingKey: string) => Promise<unknown>;
  };

  await ensureOrderTopology(ch);
  await ch.prefetch(5);

  async function handle(msg: any): Promise<void> {
    if (!msg) return;

    const raw = typeof msg.content?.toString === 'function' ? (msg.content.toString() as string) : String(msg.content);
    const payload = safeJsonParse<any>(raw);
    const eventType = (msg?.properties?.type ?? payload?.eventType ?? payload?.type) as string | undefined;
    const eventId = getEventId(msg);

    // Parse failure => poison message, send to DLQ
    if (!eventType) {
      try {
        ch.sendToQueue(ORDER_QUEUE_PROJECTION_DLQ, msg.content, {
          persistent: true,
          headers: { ...(msg.properties?.headers ?? {}), 'x-event-id': eventId },
          contentType: 'application/json',
        });
        await ch.waitForConfirms();
        ch.ack(msg);
      } catch (err: unknown) {
        console.error('[projection-worker] failed to send poison message to DLQ', err);
        // Don't ACK - let RabbitMQ redeliver
      }
      return;
    }

    let event: OrderEvent | null = null;
    
    if (eventType === 'order.created') {
      event = {
        eventId,
        type: 'order.created',
        payload: {
          orderId: String(payload?.orderId ?? payload?.order_id),
          productId: String(payload?.productId ?? payload?.product_id),
          quantity: Number(payload?.quantity),
          createdAt: String(payload?.createdAt ?? payload?.created_at ?? new Date().toISOString()),
        },
      };
    } else if (eventType === 'order.confirmed') {
      event = {
        eventId,
        type: 'order.confirmed',
        payload: {
          orderId: String(payload?.orderId ?? payload?.order_id),
          ...(payload?.reservationId && { reservationId: String(payload.reservationId) }),
          ...(payload?.paymentId && { paymentId: String(payload.paymentId) }),
        },
      };
    } else if (eventType === 'order.failed') {
      event = {
        eventId,
        type: 'order.failed',
        payload: { orderId: String(payload?.orderId ?? payload?.order_id) },
      };
    }

    // Invalid event type => send to DLQ
    if (!event) {
      try {
        ch.sendToQueue(ORDER_QUEUE_PROJECTION_DLQ, msg.content, {
          persistent: true,
          headers: { ...(msg.properties?.headers ?? {}), 'x-event-id': eventId },
          contentType: 'application/json',
        });
        await ch.waitForConfirms();
        ch.ack(msg);
      } catch (err: unknown) {
        console.error('[projection-worker] failed to send invalid event to DLQ', err);
        // Don't ACK - let RabbitMQ redeliver
      }
      return;
    }

    try {
      // Production-grade: Atomic transaction for projection update
      // applyProjection already handles idempotency internally via projection_processed_events
      await withTx(async (tx) => {
        await applyProjection(event, tx);
      });
      
      console.log(`[projection-worker] applied projection eventId=${eventId} type=${event.type} orderId=${event.payload.orderId}`);
      ch.ack(msg);
    } catch (err: unknown) {
      // Error handling: get retry count from DB (durable) and increment atomically
      let nextRetries: number;
      nextRetries = await withTx(async (tx) => {
        const currentRetries = await getRetryCount(tx, eventId, msg);
        const newRetries = currentRetries + 1;
        await incrementRetryCount(tx, eventId);
        return newRetries;
      });

      if (nextRetries >= 3) {
        // Max retries reached: send to DLQ
        try {
          ch.sendToQueue(ORDER_QUEUE_PROJECTION_DLQ, msg.content, {
            persistent: true,
            headers: { ...(msg.properties?.headers ?? {}), 'x-retries': nextRetries, 'x-event-id': eventId },
            contentType: 'application/json',
          });
          await ch.waitForConfirms(); // Ensure message is published before ACK

          trackMessageDLQ(ORDER_QUEUE_PROJECTION, event.type, nextRetries);
          console.warn(`[projection-worker] DLQ eventId=${eventId} type=${event.type} retries=${nextRetries}`, err);
          ch.ack(msg);
        } catch (dlqErr: unknown) {
          console.error('[projection-worker] failed to send to DLQ', dlqErr);
          // Don't ACK - let RabbitMQ redeliver
        }
        return;
      }

      // Transient failure: route to retry queue
      try {
        ch.sendToQueue(ORDER_QUEUE_PROJECTION_RETRY, msg.content, {
          persistent: true,
          headers: { ...(msg.properties?.headers ?? {}), 'x-retries': nextRetries, 'x-event-id': eventId },
          contentType: 'application/json',
        });
        await ch.waitForConfirms(); // Ensure message is published before ACK

        trackMessageRetry(ORDER_QUEUE_PROJECTION, event.type, nextRetries);
        console.warn(`[projection-worker] retrying eventId=${eventId} type=${event.type} retries=${nextRetries}`, err);
        ch.ack(msg);
        await sleep(10);
      } catch (retryErr: unknown) {
        console.error('[projection-worker] failed to send to retry queue', retryErr);
        // Don't ACK - let RabbitMQ redeliver
      }
      return;
    }
  }

  await ch.consume(
    ORDER_QUEUE_PROJECTION,
    (msg: any) => {
      void handle(msg);
    },
    { noAck: false },
  );

  console.log('[projection-worker] consuming', ORDER_QUEUE_PROJECTION);
})();



