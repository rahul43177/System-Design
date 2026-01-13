
import { redis } from '../../../libs/redis/redisClient';
import { getConfirmChannel } from '../../../libs/messaging/rabbitmq';
import {
  ensureOrderTopology,
  ORDER_EXCHANGE,
  ORDER_QUEUE_DLQ,
  ORDER_QUEUE_MAIN,
  ORDER_QUEUE_RETRY,
  ORDER_ROUTING_KEY_CREATED,
} from '../../../libs/messaging/orderTopology';
import { ensureDbSchema } from '../../../libs/db/schema';
import { getPgPool, withTx, type PgClientLike } from '../../../libs/db/postgres';
import { trackMessageRetry, trackMessageDLQ } from '../../../libs/metrics/rabbitmq';

(async () => {
  const ch = (await getConfirmChannel()) as unknown as {
    prefetch: (count: number) => Promise<void> | void;
    consume: (queue: string, onMessage: (msg: any) => void, options?: unknown) => Promise<unknown>;
    ack: (msg: any) => void;
    sendToQueue: (queue: string, content: unknown, options?: unknown) => boolean;
    waitForConfirms: () => Promise<void>;
    publish: (exchange: string, routingKey: string, content: unknown, options?: unknown) => boolean;
    assertExchange: (name: string, type: string, options?: unknown) => Promise<unknown>;
    assertQueue: (name: string, options?: unknown) => Promise<unknown>;
    bindQueue: (queue: string, exchange: string, routingKey: string) => Promise<unknown>;
  };

  await ensureDbSchema();
  await ensureOrderTopology(ch);
  await ch.prefetch(1);

  type OrderCreatedEvent = {
    orderId: string;
    productId: string;
    quantity: number;
    createdAt: string;
    fail?: boolean;
    failTimes?: number;
  };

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
  async function getRetryCount(tx: PgClientLike, eventId: string | null, msg: any): Promise<number> {
    if (eventId) {
      const result = await tx.query(
        `SELECT retry_count FROM message_retry_tracking WHERE event_id = $1`,
        [eventId],
      );
      if (result.rows.length > 0) {
        return Number(result.rows[0].retry_count) || 0;
      }
    }
    // Fallback to headers for backward compatibility
    const headers = (msg?.properties?.headers ?? {}) as Record<string, unknown>;
    const raw = headers['x-retries'];
    if (typeof raw === 'number') return raw;
    if (typeof raw === 'string') {
      const n = Number(raw);
      return Number.isFinite(n) ? n : 0;
    }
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

  function getEventId(msg: any): string | null {
    const headers = (msg?.properties?.headers ?? {}) as Record<string, unknown>;
    const headerId = headers['x-event-id'];
    if (typeof headerId === 'string' && headerId.length > 0) return headerId;
    const messageId = msg?.properties?.messageId;
    if (typeof messageId === 'string' && messageId.length > 0) return messageId;
    return null;
  }

  /**
   * Check if event was already processed (idempotency)
   * Uses Redis for fast lookups with TTL
   */
  async function isDuplicate(eventId: string): Promise<boolean> {
    const key = `events:processed:${eventId}`;
    const res = await redis.set(key, '1', 'NX', 'EX', 60 * 60 * 24 * 7);
    return res !== 'OK';
  }

  /**
   * Mark event as processed in Redis (for idempotency check)
   */
  async function markEventProcessed(eventId: string): Promise<void> {
    const key = `events:processed:${eventId}`;
    await redis.set(key, '1', 'EX', 60 * 60 * 24 * 7);
  }

  /**
   * Update order status within a transaction
   */
  async function markOrderStatus(tx: PgClientLike, orderId: string, status: string): Promise<void> {
    await tx.query(`UPDATE orders SET status = $2, updated_at = NOW() WHERE id = $1`, [orderId, status]);
  }

  async function shouldFail(event: OrderCreatedEvent): Promise<boolean> {
    if (event.fail === true) return true;
    if (typeof event.failTimes === 'number' && event.failTimes > 0) {
      const key = `order:failures:${event.orderId}`;
      const count = await (redis as unknown as { incr: (k: string) => Promise<number> }).incr(key);
      await redis.set(key, String(count), 'EX', 60 * 60); // keep counters bounded
      return count <= event.failTimes;
    }
    return false;
  }

  async function handleMessage(msg: any): Promise<void> {
    if (!msg) return;

    const raw = typeof msg.content?.toString === 'function' ? (msg.content.toString() as string) : String(msg.content);
    const event = safeJsonParse<OrderCreatedEvent>(raw);
    const eventId = getEventId(msg);

    // Parse failure => poison message, send to DLQ
    if (!event) {
      try {
        ch.sendToQueue(ORDER_QUEUE_DLQ, msg.content, {
          persistent: true,
          headers: { ...(msg.properties?.headers ?? {}), 'x-event-id': eventId || 'unknown' },
          contentType: 'application/json',
        });
        await ch.waitForConfirms();
        ch.ack(msg);
      } catch (err: unknown) {
        console.error('[worker] failed to send poison message to DLQ', err);
        // Don't ACK - let RabbitMQ redeliver
      }
      return;
    }

    // Idempotency check (before any processing)
    if (eventId) {
      const dup = await isDuplicate(eventId);
      if (dup) {
        console.log(`[worker] duplicate event ignored eventId=${eventId}`);
        ch.ack(msg);
        return;
      }
    }

    try {
      // Business logic: check if should fail (for testing)
      if (await shouldFail(event)) throw new Error('simulated_failure');

      // Production-grade: Atomic transaction for DB updates
      await withTx(async (tx) => {
        await markOrderStatus(tx, event.orderId, 'PROCESSED');
      });
      
      // Mark as processed for idempotency (Redis, outside transaction for performance)
      // Note: Redis failure won't rollback DB transaction - acceptable tradeoff for performance
      // In production, consider using Redis transaction or compensating action
      if (eventId) {
        try {
          await markEventProcessed(eventId);
        } catch (redisErr: unknown) {
          console.warn('[worker] failed to mark event processed in Redis (non-critical)', redisErr);
          // Continue - DB update succeeded, Redis is just for fast duplicate detection
        }
      }

      console.log(`[worker] processed orderId=${event.orderId} eventId=${eventId || 'no-id'}`);
      ch.ack(msg);
    } catch (err: unknown) {
      // Error handling: get retry count from DB (durable) and increment atomically
      let nextRetries: number;
      if (eventId) {
        nextRetries = await withTx(async (tx) => {
          const currentRetries = await getRetryCount(tx, eventId, msg);
          const newRetries = currentRetries + 1;
          await incrementRetryCount(tx, eventId);
          return newRetries;
        });
      } else {
        // Fallback: use header-based retry count
        const headers = (msg?.properties?.headers ?? {}) as Record<string, unknown>;
        const raw = headers['x-retries'];
        const currentRetries = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) || 0 : 0;
        nextRetries = currentRetries + 1;
      }

      if (nextRetries >= 3) {
        // Max retries reached: send to DLQ
        // Saga-safe: Don't mark as FAILED here - let saga orchestrator decide final state
        // The order status remains unchanged, allowing saga to handle final state
        try {

          ch.sendToQueue(ORDER_QUEUE_DLQ, msg.content, {
            persistent: true,
            headers: { ...(msg.properties?.headers ?? {}), 'x-retries': nextRetries, 'x-event-id': eventId || 'unknown' },
            contentType: 'application/json',
          });
          await ch.waitForConfirms(); // Ensure message is published before ACK

          trackMessageDLQ(ORDER_QUEUE_MAIN, 'order.created', nextRetries);
          console.warn(`[worker] DLQ orderId=${event.orderId} eventId=${eventId || 'no-id'} retries=${nextRetries}`, err);
          ch.ack(msg);
        } catch (dlqErr: unknown) {
          console.error('[worker] failed to send to DLQ', dlqErr);
          // Don't ACK - let RabbitMQ redeliver
        }
        return;
      }

      // Transient failure: route to retry queue
      // Retry count already incremented above
      try {

        ch.sendToQueue(ORDER_QUEUE_RETRY, msg.content, {
          persistent: true,
          headers: { ...(msg.properties?.headers ?? {}), 'x-retries': nextRetries, 'x-event-id': eventId || 'unknown' },
          contentType: 'application/json',
        });
        await ch.waitForConfirms(); // Ensure message is published before ACK

        trackMessageRetry(ORDER_QUEUE_MAIN, 'order.created', nextRetries);
        console.warn(`[worker] retrying orderId=${event.orderId} eventId=${eventId || 'no-id'} retries=${nextRetries}`, err);
        ch.ack(msg);
      } catch (retryErr: unknown) {
        console.error('[worker] failed to send to retry queue', retryErr);
        // Don't ACK - let RabbitMQ redeliver
      }
      return;
    }
  }

  await ch.consume(
    ORDER_QUEUE_MAIN,
    (msg: any) => {
      void handleMessage(msg);
    },
    { noAck: false },
  );

  console.log('[worker] consuming', ORDER_QUEUE_MAIN, 'via', ORDER_EXCHANGE, ORDER_ROUTING_KEY_CREATED);
})();
