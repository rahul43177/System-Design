import express, { type Request, type Response } from 'express';
import { ensureDbSchema } from '../../../libs/db/schema';
import { getPgPool } from '../../../libs/db/postgres';
import { loggingMiddleware } from '../../../libs/logging/middleware';
import { metricsHandler, metricsMiddleware } from '../../../libs/metrics/middleware';
import { withTrace } from '../../../libs/tracing/trace';

const app = express();
app.use(express.json());
app.use(withTrace);
app.use(loggingMiddleware('order-query-service'));
app.use(metricsMiddleware('order-query-service'));

app.get('/health', (_req: Request, res: Response) =>
  res.json({ service: 'order-query-service', status: 'ok' }),
);
app.get('/metrics', metricsHandler);

type OrderReadModelRow = {
  orderId: string;
  productId: string;
  quantity: number;
  status: string;
  reservationId?: string | null;
  paymentId?: string | null;
  createdAt: string;
  updatedAt: string;
};

app.get('/orders', async (_req: Request, res: Response) => {
  await ensureDbSchema();
  const db = getPgPool();
  const result = await db.query(
    `
    SELECT order_id, product_id, quantity, status, reservation_id, payment_id, created_at, updated_at
    FROM order_read_model
    ORDER BY created_at DESC
    LIMIT 100
  `,
  );

  const orders: OrderReadModelRow[] = result.rows.map((r: any) => ({
    orderId: String(r.order_id),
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

const port = Number(process.env.PORT ?? 3005);
app.listen(port, () => console.log(`order-query-service running on :${port}`));


