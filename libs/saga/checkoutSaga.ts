import { randomUUID } from 'crypto';
import type { PgClientLike } from '../db/postgres';
import { insertOutboxEvent } from '../outbox/outbox';
import { appendEvent, getCurrentOrderVersionForUpdate } from '../eventSourcing/eventStore';
import { fetchWithTimeout } from '../timeouts/timeouts';
import { createCircuitBreaker } from '../circuitBreaker/circuitBreaker';
import { getTimeout } from '../config/config';
import { createLogger } from '../logging/logger';

const logger = createLogger({ component: 'checkout-saga' });

export type CheckoutSagaInput = {
  orderId: string;
  productId: string;
  quantity: number;
  amountCents: number;
  inventoryUrl: string;
  paymentUrl: string;
  traceId?: string;
  failPayment?: boolean;
  failInventory?: boolean;
  timeoutPayment?: boolean;
  timeoutInventory?: boolean;
};

export type CheckoutSagaResult = {
  orderId: string;
  status: 'CONFIRMED' | 'FAILED';
  reservationId?: string;
  paymentId?: string;
};

// Circuit breakers for external services
const inventoryCircuitBreaker = createCircuitBreaker('inventory-service', {
  failureThreshold: 5,
  timeout: 30000,
});

const paymentCircuitBreaker = createCircuitBreaker('payment-service', {
  failureThreshold: 5,
  timeout: 30000,
});

async function postJson<T>(url: string, body: unknown, traceId?: string): Promise<T> {
  const timeout = getTimeout('http');
  const r = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(traceId ? { 'x-trace-id': traceId } : {}) },
      body: JSON.stringify(body),
    },
    timeout,
  );
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(`POST ${url} failed: ${r.status} ${text}`);
  }
  return (await r.json()) as T;
}

export async function checkoutSaga(tx: PgClientLike, input: CheckoutSagaInput): Promise<CheckoutSagaResult> {
  let reservationId: string | undefined;
  let paymentId: string | undefined;

  try {
    // Step 1: reserve inventory (with circuit breaker)
    const reserve = await inventoryCircuitBreaker.call(() =>
      postJson<{ reservationId: string }>(
        `${input.inventoryUrl}/inventory/reserve`,
        {
          orderId: input.orderId,
          productId: input.productId,
          quantity: input.quantity,
          fail: input.failInventory === true,
          timeout: input.timeoutInventory === true,
        },
        input.traceId,
      ),
    );
    reservationId = reserve.reservationId;

    // Step 2: charge payment (with circuit breaker)
    const charge = await paymentCircuitBreaker.call(() =>
      postJson<{ paymentId: string }>(
        `${input.paymentUrl}/payments/charge`,
        {
          orderId: input.orderId,
          amountCents: input.amountCents,
          fail: input.failPayment === true,
          timeout: input.timeoutPayment === true,
        },
        input.traceId,
      ),
    );
    paymentId = charge.paymentId;

    // Step 3: confirm order + outbox event (same DB tx)
    await tx.query(
      `UPDATE orders SET status = $2, reservation_id = $3, payment_id = $4, updated_at = NOW() WHERE id = $1`,
      [input.orderId, 'CONFIRMED', reservationId, paymentId],
    );

    const currentVersion = await getCurrentOrderVersionForUpdate(tx, input.orderId);
    const confirmedPayload = { orderId: input.orderId, reservationId, paymentId };
    const confirmedEvent = await appendEvent(tx, {
      aggregateType: 'order',
      aggregateId: input.orderId,
      expectedVersion: currentVersion,
      eventType: 'order.confirmed',
      payload: confirmedPayload,
    });

    await insertOutboxEvent(tx, {
      id: confirmedEvent.id,
      aggregateType: 'order',
      aggregateId: input.orderId,
      eventType: 'order.confirmed',
      routingKey: 'order.confirmed',
      payload: confirmedPayload,
    });

    logger.info({ orderId: input.orderId, reservationId, paymentId }, 'Saga completed successfully');
    return { orderId: input.orderId, status: 'CONFIRMED', reservationId, paymentId };
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    logger.error(
      { orderId: input.orderId, error: errorMessage, reservationId, paymentId },
      'Saga failed, starting compensation',
    );

    const compensationErrors: string[] = [];

    // Compensation (best-effort): refund payment first
    if (paymentId) {
      try {
        await postJson(`${input.paymentUrl}/payments/refund`, { paymentId }, input.traceId);
        logger.info({ orderId: input.orderId, paymentId }, 'Payment refunded successfully');
      } catch (compErr: unknown) {
        const compErrorMsg = compErr instanceof Error ? compErr.message : String(compErr);
        compensationErrors.push(`refund_failed: ${compErrorMsg}`);
        logger.warn({ orderId: input.orderId, paymentId, error: compErrorMsg }, 'Payment refund failed');
      }
    }

    // Compensation: release inventory reservation
    if (reservationId) {
      try {
        await postJson(`${input.inventoryUrl}/inventory/release`, { reservationId }, input.traceId);
        logger.info({ orderId: input.orderId, reservationId }, 'Inventory reservation released successfully');
      } catch (compErr: unknown) {
        const compErrorMsg = compErr instanceof Error ? compErr.message : String(compErr);
        compensationErrors.push(`release_failed: ${compErrorMsg}`);
        logger.warn({ orderId: input.orderId, reservationId, error: compErrorMsg }, 'Inventory release failed');
      }
    }

    // Update order status to FAILED
    await tx.query(`UPDATE orders SET status = $2, updated_at = NOW() WHERE id = $1`, [input.orderId, 'FAILED']);
    const currentVersion = await getCurrentOrderVersionForUpdate(tx, input.orderId);
    const failedPayload = {
      orderId: input.orderId,
      error: errorMessage,
      compensationErrors: compensationErrors.length > 0 ? compensationErrors : undefined,
    };
    const failedEvent = await appendEvent(tx, {
      aggregateType: 'order',
      aggregateId: input.orderId,
      expectedVersion: currentVersion,
      eventType: 'order.failed',
      payload: failedPayload,
    });

    await insertOutboxEvent(tx, {
      id: failedEvent.id,
      aggregateType: 'order',
      aggregateId: input.orderId,
      eventType: 'order.failed',
      routingKey: 'order.failed',
      payload: failedPayload,
    });

    logger.error(
      { orderId: input.orderId, compensationErrors },
      compensationErrors.length > 0 ? 'Saga failed with compensation errors' : 'Saga failed, compensation successful',
    );

    return { orderId: input.orderId, status: 'FAILED' };
  }
}