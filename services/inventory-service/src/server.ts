
import { randomUUID } from 'crypto';
import express, { type Request, type Response } from 'express';
import { loggingMiddleware } from '../../../libs/logging/middleware';
import { metricsHandler, metricsMiddleware } from '../../../libs/metrics/middleware';
import { withTrace } from '../../../libs/tracing/trace';
import { getPgPool, waitForPostgres } from '../../../libs/db/postgres';
import { ensureDbSchema } from '../../../libs/db/schema';

const app = express();
app.use(express.json());
app.use(withTrace);
app.use(loggingMiddleware('inventory-service'));
app.use(metricsMiddleware('inventory-service'));

app.get('/health', (_req: Request, res: Response) => res.json({ service: 'inventory-service', status: 'ok' }));
app.get('/metrics', metricsHandler);

type ReserveBody = { orderId: string; productId: string; quantity: number; fail?: boolean; timeout?: boolean };
type ReleaseBody = { reservationId: string };

const reservations = new Map<string, { reservationId: string; orderId: string; productId: string; quantity: number }>();

async function ensureReady(): Promise<void> {
  await waitForPostgres();
  await ensureDbSchema();
}

function isReserveBody(body: unknown): body is ReserveBody {
  if (typeof body !== 'object' || body === null) return false;
  const b = body as Record<string, unknown>;
  return (
    typeof b.orderId === 'string' &&
    typeof b.productId === 'string' &&
    typeof b.quantity === 'number' &&
    (b.fail === undefined || typeof b.fail === 'boolean') &&
    (b.timeout === undefined || typeof b.timeout === 'boolean')
  );
}

function isReleaseBody(body: unknown): body is ReleaseBody {
  if (typeof body !== 'object' || body === null) return false;
  const b = body as Record<string, unknown>;
  return typeof b.reservationId === 'string';
}

async function checkProductExists(productId: string): Promise<boolean> {
  await ensureReady();
  const pg = getPgPool();
  const result = await pg.query(`SELECT id FROM products WHERE id = $1`, [productId]);
  return result.rows.length > 0;
}

async function checkStock(productId: string, quantity: number): Promise<boolean> {
  await ensureReady();
  const pg = getPgPool();
  const result = await pg.query(`SELECT stock FROM products WHERE id = $1`, [productId]);
  if (result.rows.length === 0) return false;
  const stock = Number(result.rows[0].stock || 0);
  return stock >= quantity;
}

app.post('/inventory/reserve', async (req: Request, res: Response) => {
  if (!isReserveBody(req.body)) return res.status(400).json({ error: 'invalid_body' });
  const body = req.body;

  // Simulate timeout if requested
  if (body.timeout === true) {
    await new Promise((resolve) => setTimeout(resolve, 60000)); // Wait 60 seconds
    return res.status(504).json({ error: 'timeout' });
  }

  // Fail if requested
  if (body.fail === true) {
    return res.status(402).json({ error: 'inventory_reserve_failed' });
  }

  await ensureReady();

  // Validate product exists
  const productExists = await checkProductExists(body.productId);
  if (!productExists) {
    return res.status(404).json({ error: 'product_not_found', productId: body.productId });
  }

  // Check stock availability
  const hasStock = await checkStock(body.productId, body.quantity);
  if (!hasStock) {
    return res.status(409).json({ error: 'insufficient_stock', productId: body.productId, requested: body.quantity });
  }

  const reservationId = randomUUID();
  reservations.set(reservationId, {
    reservationId,
    orderId: body.orderId,
    productId: body.productId,
    quantity: body.quantity,
  });
  return res.status(201).json({ reservationId });
});

app.post('/inventory/release', async (req: Request, res: Response) => {
  if (!isReleaseBody(req.body)) return res.status(400).json({ error: 'invalid_body' });
  const body = req.body;

  const reservation = reservations.get(body.reservationId);
  if (!reservation) {
    return res.status(404).json({ error: 'reservation_not_found', reservationId: body.reservationId });
  }

  reservations.delete(body.reservationId);
  return res.status(200).json({ released: true, reservationId: body.reservationId });
});

const port = Number(process.env.PORT ?? 3003);
app.listen(port, () => console.log(`inventory-service running on :${port}`));
