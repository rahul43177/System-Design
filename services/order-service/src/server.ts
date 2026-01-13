
import { randomUUID } from 'crypto';
import express, { type Request, type Response } from 'express';
import { idempotency } from '../../../libs/idempotency/middleware';
import { loggingMiddleware } from '../../../libs/logging/middleware';
import { metricsHandler, metricsMiddleware } from '../../../libs/metrics/middleware';
import { requireAuth } from '../../../libs/security/auth';
import { rateLimit } from '../../../libs/rateLimiting/middleware';
import { getConfig } from '../../../libs/config/config';
import { ensureDbSchema } from '../../../libs/db/schema';
import { withTx, type PgClientLike, getPgPool } from '../../../libs/db/postgres';
import { insertOutboxEvent } from '../../../libs/outbox/outbox';
import { checkoutSaga } from '../../../libs/saga/checkoutSaga';
import { appendEvent } from '../../../libs/eventSourcing/eventStore';
import { loadOrderEvents } from '../../../libs/eventSourcing/eventStore';
import { withTrace } from '../../../libs/tracing/trace';
import type { TraceRequest } from '../../../libs/tracing/trace';

const app = express();
app.use(express.json());
app.use(withTrace);
app.use(loggingMiddleware('order-service'));
app.use(metricsMiddleware('order-service'));

// Rate limiting (if enabled)
if (getConfig().features.enableRateLimiting) {
  app.use(rateLimit({ windowMs: 60000, maxRequests: 100 }));
}

app.use(idempotency());

app.get('/health', (_req: Request, res: Response) => res.json({ service: 'order-service', status: 'ok' }));
app.get('/metrics', metricsHandler);

type CheckoutBody = {
  productId: string;
  quantity: number;
};

type OrderRow = {
  id: string;
  productId: string;
  quantity: number;
  status: string;
  reservationId?: string | null;
  paymentId?: string | null;
  createdAt: string;
  updatedAt: string;
};

type OrderCreatedEventPayload = {
  orderId: string;
  productId: string;
  quantity: number;
  createdAt: string;
  /**
   * If true, worker always fails this message (drives it to DLQ after retries).
   */
  fail?: boolean;
  /**
   * Worker fails N times, then succeeds (transient failure demo).
   */
  failTimes?: number;
};

function nowIso(): string {
  return new Date().toISOString();
}

async function ensureReady(): Promise<void> {
  await ensureDbSchema();
}

function isCheckoutBody(body: unknown): body is CheckoutBody {
  if (typeof body !== 'object' || body === null) return false;
  const maybe = body as Record<string, unknown>;
  return typeof maybe.productId === 'string' && typeof maybe.quantity === 'number';
}

/**
 * Checkout endpoint (write path) protected by Redis-backed idempotency middleware.
 * Re-send the same request with the same `Idempotency-Key` and you'll get the same response.
 * Creates order in DB and publishes order.created event via Outbox pattern.
 */
app.post('/checkout', requireAuth(), async (req: Request, res: Response) => {
  if (!isCheckoutBody(req.body)) return res.status(400).json({ error: 'invalid_body' });
  const body = req.body;

  await ensureReady();

  const orderId = randomUUID();
  const createdAt = nowIso();

  await withTx(async (tx: PgClientLike) => {
    await tx.query(
      `
      INSERT INTO orders (id, product_id, quantity, status, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5::timestamptz, $5::timestamptz)
    `,
      [orderId, body.productId, body.quantity, 'CREATED', createdAt],
    );

    const payload: OrderCreatedEventPayload = {
      orderId,
      productId: body.productId,
      quantity: body.quantity,
      createdAt,
    };

    // Selective event sourcing: append immutable event with optimistic versioning (create => expectedVersion 0).
    const event = await appendEvent(tx, {
      aggregateType: 'order',
      aggregateId: orderId,
      expectedVersion: 0,
      eventType: 'order.created',
      payload,
    });

    await insertOutboxEvent(tx, {
      id: event.id, // critical: outbox row id == event id => stable messageId / eventId for projections
      aggregateType: 'order',
      aggregateId: orderId,
      eventType: 'order.created',
      routingKey: 'order.created',
      payload,
    });
  });

  return res.status(201).json({ orderId });
});

function isSagaCheckoutBody(
  body: unknown,
): body is {
  productId: string;
  quantity: number;
  amountCents?: number;
  failPayment?: boolean;
  failInventory?: boolean;
  timeoutPayment?: boolean;
  timeoutInventory?: boolean;
} {
  if (typeof body !== 'object' || body === null) return false;
  const b = body as Record<string, unknown>;
  const ok =
    typeof b.productId === 'string' &&
    typeof b.quantity === 'number' &&
    (b.amountCents === undefined || typeof b.amountCents === 'number') &&
    (b.failPayment === undefined || typeof b.failPayment === 'boolean') &&
    (b.failInventory === undefined || typeof b.failInventory === 'boolean') &&
    (b.timeoutPayment === undefined || typeof b.timeoutPayment === 'boolean') &&
    (b.timeoutInventory === undefined || typeof b.timeoutInventory === 'boolean');
  return ok;
}

async function fetchProductPrice(productId: string): Promise<number> {
  const productUrl = process.env.PRODUCT_URL ?? 'http://localhost:3001';
  const response = await fetch(`${productUrl}/products/${productId}`);
  if (!response.ok) {
    throw new Error(`Product not found: ${productId}`);
  }
  const product = (await response.json()) as { priceCents: number };
  return product.priceCents;
}

/**
 * Saga-orchestrated checkout:
 * - Create order in DB (PENDING)
 * - Reserve inventory + charge payment (HTTP)
 * - Confirm order or compensate (FAILED)
 * - Emit outbox event (confirmed/failed) inside DB transaction
 */
app.post('/checkout-saga', requireAuth(), async (req: Request, res: Response) => {
  if (!isSagaCheckoutBody(req.body)) return res.status(400).json({ error: 'invalid_body' });
  const body = req.body;

  await ensureReady();

  const orderId = randomUUID();

  // Fetch product price if not provided
  let amountCents = body.amountCents;
  if (amountCents === undefined) {
    try {
      const productPrice = await fetchProductPrice(body.productId);
      amountCents = productPrice * body.quantity;
    } catch (err) {
      return res.status(404).json({ error: 'product_not_found', productId: body.productId });
    }
  }

  const inventoryUrl = process.env.INVENTORY_URL ?? 'http://localhost:3003';
  const paymentUrl = process.env.PAYMENT_URL ?? 'http://localhost:3004';

  const result = await withTx(async (tx: PgClientLike) => {
    await tx.query(
      `INSERT INTO orders (id, product_id, quantity, status, created_at, updated_at) VALUES ($1,$2,$3,$4,NOW(),NOW())`,
      [orderId, body.productId, body.quantity, 'PENDING'],
    );

    // Outbox for "order.created" is optional here; the important outbox events are confirmed/failed.
    return checkoutSaga(tx, {
      orderId,
      productId: body.productId,
      quantity: body.quantity,
      amountCents,
      inventoryUrl,
      paymentUrl,
      traceId: (req as TraceRequest).traceId,
      ...(body.failPayment !== undefined ? { failPayment: body.failPayment } : {}),
      ...(body.failInventory !== undefined ? { failInventory: body.failInventory } : {}),
      ...(body.timeoutPayment !== undefined ? { timeoutPayment: body.timeoutPayment } : {}),
      ...(body.timeoutInventory !== undefined ? { timeoutInventory: body.timeoutInventory } : {}),
    });
  });

  return res.status(result.status === 'CONFIRMED' ? 201 : 409).json(result);
});

// Audit trail (Event Sourcing): see full immutable history for an order.
app.get('/orders/:id/events', async (req: Request, res: Response) => {
  const id = req.params.id;
  if (!id) return res.status(400).json({ error: 'missing_id' });
  await ensureReady();
  const db = getPgPool();
  const events = await loadOrderEvents(id, db);
  res.json(events);
});

function isCreateOrderBody(body: unknown): body is { productId: string; quantity: number; fail?: boolean; failTimes?: number } {
  if (typeof body !== 'object' || body === null) return false;
  const maybe = body as Record<string, unknown>;
  const productOk = typeof maybe.productId === 'string';
  const qtyOk = typeof maybe.quantity === 'number';
  const failOk = maybe.fail === undefined || typeof maybe.fail === 'boolean';
  const failTimesOk = maybe.failTimes === undefined || typeof maybe.failTimes === 'number';
  return productOk && qtyOk && failOk && failTimesOk;
}

/**
 * Async order creation (Outbox pattern):
 * - Inserts order row
 * - Inserts outbox event row (same DB transaction)
 * - Does NOT publish directly to RabbitMQ (outbox worker will publish reliably)
 */
app.post('/orders', requireAuth(), async (req: Request, res: Response) => {
  if (!isCreateOrderBody(req.body)) return res.status(400).json({ error: 'invalid_body' });
  const body = req.body;

  await ensureReady();

  const orderId = randomUUID();
  const createdAt = nowIso();

  await withTx(async (tx: PgClientLike) => {
    await tx.query(
      `
      INSERT INTO orders (id, product_id, quantity, status, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5::timestamptz, $5::timestamptz)
    `,
      [orderId, body.productId, body.quantity, 'CREATED', createdAt],
    );

    const payload: OrderCreatedEventPayload = {
      orderId,
      productId: body.productId,
      quantity: body.quantity,
      createdAt,
      ...(body.fail ? { fail: true } : {}),
      ...(body.failTimes !== undefined ? { failTimes: body.failTimes } : {}),
    };

    // Selective event sourcing: append immutable event with optimistic versioning (create => expectedVersion 0).
    const event = await appendEvent(tx, {
      aggregateType: 'order',
      aggregateId: orderId,
      expectedVersion: 0,
      eventType: 'order.created',
      payload,
    });

    await insertOutboxEvent(tx, {
      id: event.id, // critical: outbox row id == event id => stable messageId / eventId for projections
      aggregateType: 'order',
      aggregateId: orderId,
      eventType: 'order.created',
      routingKey: 'order.created',
      payload,
    });
  });

  return res.status(202).json({ orderId });
});

// Write-model debug endpoint (CQRS read model lives in order-query-service)
app.get('/orders-write', async (_req: Request, res: Response) => {
  await ensureReady();
  const db = getPgPool();
  const result = await db.query(
    `
    SELECT id, product_id, quantity, status, reservation_id, payment_id, created_at, updated_at
    FROM orders
    ORDER BY created_at DESC
    LIMIT 100
  `,
  );
  const orders: OrderRow[] = result.rows.map((r: any) => ({
    id: String(r.id),
    productId: String(r.product_id),
    quantity: Number(r.quantity),
    status: String(r.status),
    reservationId: r.reservation_id ?? null,
    paymentId: r.payment_id ?? null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  }));
  res.json(orders);
});

const port = Number(process.env.PORT ?? 3002);
app.listen(port, () => console.log(`order-service running on :${port}`));
