export const ORDER_EXCHANGE = 'order.exchange' as const;
export const ORDER_ROUTING_KEY_CREATED = 'order.created' as const;
export const ORDER_ROUTING_KEY_CONFIRMED = 'order.confirmed' as const;
export const ORDER_ROUTING_KEY_FAILED = 'order.failed' as const;

export const ORDER_QUEUE_MAIN = 'order.main' as const;
export const ORDER_QUEUE_RETRY = 'order.retry' as const;
export const ORDER_QUEUE_DLQ = 'order.dlq' as const;

export const ORDER_QUEUE_PROJECTION = 'order.projection' as const;
export const ORDER_QUEUE_PROJECTION_RETRY = 'order.projection.retry' as const;
export const ORDER_QUEUE_PROJECTION_DLQ = 'order.projection.dlq' as const;

export type AmqpChannelLike = {
  assertExchange: (name: string, type: string, options?: unknown) => Promise<unknown>;
  assertQueue: (name: string, options?: unknown) => Promise<unknown>;
  bindQueue: (queue: string, exchange: string, routingKey: string) => Promise<unknown>;
};

/**
 * Industry-standard topology:
 * - direct exchange: order.exchange
 * - main queue: order.main (bound with order.created)
 * - retry queue: order.retry (TTL 5s, dead-letters back to exchange/routing key)
 * - dlq: order.dlq (poison messages)
 */
export async function ensureOrderTopology(ch: AmqpChannelLike): Promise<void> {
  await ch.assertExchange(ORDER_EXCHANGE, 'direct', { durable: true });

  await ch.assertQueue(ORDER_QUEUE_MAIN, { durable: true });
  await ch.bindQueue(ORDER_QUEUE_MAIN, ORDER_EXCHANGE, ORDER_ROUTING_KEY_CREATED);

  await ch.assertQueue(ORDER_QUEUE_RETRY, {
    durable: true,
    arguments: {
      'x-message-ttl': 5_000,
      'x-dead-letter-exchange': ORDER_EXCHANGE,
      'x-dead-letter-routing-key': ORDER_ROUTING_KEY_CREATED,
    },
  });

  await ch.assertQueue(ORDER_QUEUE_DLQ, { durable: true });

  // CQRS projection queues (read-model maintenance)
  await ch.assertQueue(ORDER_QUEUE_PROJECTION, { durable: true });
  await ch.bindQueue(ORDER_QUEUE_PROJECTION, ORDER_EXCHANGE, ORDER_ROUTING_KEY_CREATED);
  await ch.bindQueue(ORDER_QUEUE_PROJECTION, ORDER_EXCHANGE, ORDER_ROUTING_KEY_CONFIRMED);
  await ch.bindQueue(ORDER_QUEUE_PROJECTION, ORDER_EXCHANGE, ORDER_ROUTING_KEY_FAILED);

  // Retry queue for projections (5s delay). DLX routes back to projection queue via default exchange.
  await ch.assertQueue(ORDER_QUEUE_PROJECTION_RETRY, {
    durable: true,
    arguments: {
      'x-message-ttl': 5_000,
      'x-dead-letter-exchange': '',
      'x-dead-letter-routing-key': ORDER_QUEUE_PROJECTION,
    },
  });

  await ch.assertQueue(ORDER_QUEUE_PROJECTION_DLQ, { durable: true });
}


