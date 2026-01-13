
import { randomUUID } from 'crypto';
import express, { type Request, type Response } from 'express';
import { loggingMiddleware } from '../../../libs/logging/middleware';
import { metricsHandler, metricsMiddleware } from '../../../libs/metrics/middleware';
import { withTrace } from '../../../libs/tracing/trace';

const app = express();
app.use(express.json());
app.use(withTrace);
app.use(loggingMiddleware('payment-service'));
app.use(metricsMiddleware('payment-service'));

app.get('/health', (_req: Request, res: Response) => res.json({ service: 'payment-service', status: 'ok' }));
app.get('/metrics', metricsHandler);

type ChargeBody = { orderId: string; amountCents: number; fail?: boolean; timeout?: boolean };
type RefundBody = { paymentId: string; fail?: boolean };

const payments = new Map<string, { paymentId: string; orderId: string; amountCents: number }>();

function isChargeBody(body: unknown): body is ChargeBody {
  if (typeof body !== 'object' || body === null) return false;
  const b = body as Record<string, unknown>;
  return (
    typeof b.orderId === 'string' &&
    typeof b.amountCents === 'number' &&
    (b.fail === undefined || typeof b.fail === 'boolean') &&
    (b.timeout === undefined || typeof b.timeout === 'boolean')
  );
}

function isRefundBody(body: unknown): body is RefundBody {
  if (typeof body !== 'object' || body === null) return false;
  const b = body as Record<string, unknown>;
  return typeof b.paymentId === 'string' && (b.fail === undefined || typeof b.fail === 'boolean');
}

app.post('/payments/charge', async (req: Request, res: Response) => {
  if (!isChargeBody(req.body)) return res.status(400).json({ error: 'invalid_body' });
  const body = req.body;

  // Simulate timeout if requested
  if (body.timeout === true) {
    await new Promise((resolve) => setTimeout(resolve, 60000)); // Wait 60 seconds
    return res.status(504).json({ error: 'timeout' });
  }

  // Fail if requested
  if (body.fail === true) {
    return res.status(402).json({ error: 'payment_failed' });
  }

  const paymentId = randomUUID();
  payments.set(paymentId, { paymentId, orderId: body.orderId, amountCents: body.amountCents });
  return res.status(201).json({ paymentId });
});

app.post('/payments/refund', async (req: Request, res: Response) => {
  if (!isRefundBody(req.body)) return res.status(400).json({ error: 'invalid_body' });
  const body = req.body;

  // Simulate refund failure if requested (for testing compensation failure)
  if (body.fail === true) {
    return res.status(500).json({ error: 'refund_failed' });
  }

  const payment = payments.get(body.paymentId);
  if (!payment) {
    return res.status(404).json({ error: 'payment_not_found', paymentId: body.paymentId });
  }

  payments.delete(body.paymentId);
  return res.status(200).json({ refunded: true, paymentId: body.paymentId });
});

const port = Number(process.env.PORT ?? 3004);
app.listen(port, () => console.log(`payment-service running on :${port}`));
