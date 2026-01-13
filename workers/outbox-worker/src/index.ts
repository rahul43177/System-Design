import { ensureDbSchema } from '../../../libs/db/schema';
import { getPgPool, withTx, type PgClientLike } from '../../../libs/db/postgres';
import { getConfirmChannel } from '../../../libs/messaging/rabbitmq';
import { ensureOrderTopology, ORDER_EXCHANGE } from '../../../libs/messaging/orderTopology';

// Buffer is available globally in Node.js - access via globalThis for ES module compatibility
const Buffer = (globalThis as unknown as { Buffer?: { from: (s: string, enc?: string) => unknown } }).Buffer;
if (!Buffer) {
  throw new Error('Buffer is not available - this code requires Node.js');
}

type OutboxRow = {
  id: string;
  eventType: string;
  routingKey: string;
  payload: unknown;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchBatch(tx: PgClientLike, limit: number): Promise<OutboxRow[]> {
  const result = await tx.query(
    `
    SELECT id, event_type, routing_key, payload
    FROM outbox
    WHERE processed_at IS NULL
    ORDER BY created_at ASC
    LIMIT $1
    FOR UPDATE SKIP LOCKED
  `,
    [limit],
  );

  return result.rows.map((r: any) => ({
    id: String(r.id),
    eventType: String(r.event_type),
    routingKey: String(r.routing_key),
    payload: r.payload,
  }));
}

async function markProcessed(tx: PgClientLike, id: string): Promise<void> {
  await tx.query(`UPDATE outbox SET processed_at = NOW() WHERE id = $1`, [id]);
}

async function incrementAttempts(tx: PgClientLike, id: string): Promise<void> {
  await tx.query(`UPDATE outbox SET attempts = attempts + 1 WHERE id = $1`, [id]);
}

(async () => {
  await ensureDbSchema();

  let ch = (await getConfirmChannel()) as unknown as {
    publish: (exchange: string, routingKey: string, content: unknown, options?: unknown) => boolean;
    assertExchange: (name: string, type: string, options?: unknown) => Promise<unknown>;
    assertQueue: (name: string, options?: unknown) => Promise<unknown>;
    bindQueue: (queue: string, exchange: string, routingKey: string) => Promise<unknown>;
    waitForConfirms: () => Promise<void>;
    on: (event: string, handler: (err?: unknown) => void) => void;
    close: () => Promise<void>;
  };

  // Handle channel errors and reconnect
  ch.on('error', (err: unknown) => {
    console.error('[outbox-worker] channel error', err);
  });

  ch.on('close', () => {
    console.warn('[outbox-worker] channel closed, will reconnect on next publish');
    ch = null as unknown as typeof ch;
  });

  await ensureOrderTopology(ch);

  console.log('[outbox-worker] started');

  // Poll loop (simple + reliable for learning). Replace with LISTEN/NOTIFY later if desired.
  while (true) {
    try {
      // Reconnect if channel was closed
      if (!ch) {
        console.log('[outbox-worker] reconnecting channel...');
        ch = (await getConfirmChannel()) as typeof ch;
        ch.on('error', (err: unknown) => {
          console.error('[outbox-worker] channel error', err);
        });
        ch.on('close', () => {
          console.warn('[outbox-worker] channel closed, will reconnect on next publish');
          ch = null as unknown as typeof ch;
        });
        await ensureOrderTopology(ch);
      }

      const publishedCount = await withTx(async (tx) => {
        const batch = await fetchBatch(tx, 50);
        if (batch.length === 0) return 0;

        let count = 0;
        const publishPromises: Array<{ id: string; published: boolean }> = [];

        // Publish all messages first
        for (const row of batch) {
          // Critical: RabbitMQ requires Buffer, not string/object
          // Serialize payload to JSON string, then convert to Buffer
          const payloadJson = JSON.stringify(row.payload);
          const payloadBuffer = Buffer.from(payloadJson, 'utf8');

          try {
            console.log(`[outbox-worker] attempting to publish event id=${row.id} exchange=${ORDER_EXCHANGE} routingKey=${row.routingKey}`);
            
            const published = ch.publish(ORDER_EXCHANGE, row.routingKey, payloadBuffer, {
              persistent: true,
              contentType: 'application/json',
              messageId: row.id, // stable eventId for consumer de-dupe
              type: row.eventType,
              headers: { 'x-retries': 0, 'x-event-id': row.id },
            });

            console.log(`[outbox-worker] publish result id=${row.id} published=${published}`);

            if (!published) {
              // Channel buffer is full, don't mark as processed - will retry on next poll
              console.warn('[outbox-worker] publish returned false (channel buffer full); will retry later', { id: row.id });
              await incrementAttempts(tx, row.id);
              continue;
            }

            publishPromises.push({ id: row.id, published: true });
          } catch (err: unknown) {
            await incrementAttempts(tx, row.id);
            console.warn('[outbox-worker] publish failed; will retry later', { id: row.id, err });
          }
        }

        // Wait for all publishes to be confirmed by RabbitMQ
        if (publishPromises.length > 0) {
          try {
            console.log(`[outbox-worker] waiting for ${publishPromises.length} confirms...`);
            await ch.waitForConfirms();
            console.log(`[outbox-worker] confirmed ${publishPromises.length} publishes`);
            
            // Mark all as processed only after confirmation
            for (const { id } of publishPromises) {
              await markProcessed(tx, id);
              console.log(`[outbox-worker] marked as processed id=${id}`);
              count += 1;
            }
          } catch (err: unknown) {
            // Confirmation failed - don't mark as processed, will retry
            const errMsg = err instanceof Error ? err.message : String(err);
            console.error(`[outbox-worker] confirmation failed: ${errMsg}`);
            for (const { id } of publishPromises) {
              await incrementAttempts(tx, id);
            }
          }
        }

        return count;
      });

      if (publishedCount > 0) {
        console.log(`[outbox-worker] published ${publishedCount} events`);
        continue;
      }
    } catch (err: unknown) {
      console.warn('[outbox-worker] loop error', err);
    }

    await sleep(1_000);
  }
})();



