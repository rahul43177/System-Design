
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { execSync } from 'child_process';
import express, { type Request, type Response } from 'express';
import { cacheAside, invalidate } from '../../../libs/redis/cache';
import { loggingMiddleware } from '../../../libs/logging/middleware';
import { metricsHandler, metricsMiddleware } from '../../../libs/metrics/middleware';
import { requireAuth } from '../../../libs/security/auth';
import { withTrace } from '../../../libs/tracing/trace';
import { ensureDbSchema } from '../../../libs/db/schema';
import { getPgPool, waitForPostgres } from '../../../libs/db/postgres';

// Get instance identifier (container name or hostname)
function getInstanceId(): string {
  // Try reading container hostname (Docker sets this to container name)
  try {
    const hostname = readFileSync('/etc/hostname', 'utf-8').trim();
    if (hostname) return hostname;
  } catch {
    // Fallback to hostname command
    try {
      return execSync('hostname', { encoding: 'utf-8' }).trim();
    } catch {
      // Final fallback to HOSTNAME env var or container ID
      return process.env.HOSTNAME || 'unknown';
    }
  }
  return process.env.HOSTNAME || 'unknown';
}

const INSTANCE_ID = getInstanceId();

const app = express();
app.use(express.json());
app.use(withTrace);
app.use(loggingMiddleware('product-service'));
app.use(metricsMiddleware('product-service'));

app.get('/health', (_req: Request, res: Response) =>
  res.json({
    service: 'product-service',
    status: 'ok',
    instance: {
      handledBy: INSTANCE_ID,
      pid: process.pid,
    },
  }),
);
app.get('/metrics', metricsHandler);

type Product = {
  id: string;
  name: string;
  priceCents: number;
  createdAt: string;
  updatedAt: string;
};

type CreateProductBody = {
  name: string;
  priceCents: number;
};

type UpdateProductBody = Partial<CreateProductBody>;

function nowIso(): string {
  return new Date().toISOString();
}

function isCreateProductBody(body: unknown): body is CreateProductBody {
  if (typeof body !== 'object' || body === null) return false;
  const maybe = body as Record<string, unknown>;
  return typeof maybe.name === 'string' && typeof maybe.priceCents === 'number';
}

function isUpdateProductBody(body: unknown): body is UpdateProductBody {
  if (typeof body !== 'object' || body === null) return false;
  const maybe = body as Record<string, unknown>;
  const nameOk = maybe.name === undefined || typeof maybe.name === 'string';
  const priceOk = maybe.priceCents === undefined || typeof maybe.priceCents === 'number';
  return nameOk && priceOk;
}

async function ensureReady(): Promise<void> {
  await waitForPostgres();
  await ensureDbSchema();
}

// Pagination helper: parse and validate pagination params
function parsePaginationParams(req: Request): { page: number; limit: number; offset: number } {
  const query = (req as unknown as { query?: Record<string, unknown> }).query || {};
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(1000, Math.max(1, Number(query.limit) || 20)); // Cap at 1000, min 1
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}

// Cursor pagination helper
function parseCursorParams(req: Request): { cursor: string | null; limit: number } {
  const query = (req as unknown as { query?: Record<string, unknown> }).query || {};
  const cursor = typeof query.cursor === 'string' ? query.cursor : null;
  const limit = Math.min(1000, Math.max(1, Number(query.limit) || 20));
  return { cursor, limit };
}

async function loadAllProductsFromDb(): Promise<Product[]> {
  await ensureReady();
  const pg = getPgPool();
  // Deterministic ordering: ORDER BY created_at DESC, id DESC (critical for pagination consistency)
  const result = await pg.query(
    `SELECT id, name, price_cents, created_at, updated_at FROM products ORDER BY created_at DESC, id DESC LIMIT 200`,
  );
  return result.rows.map((r: any) => ({
    id: String(r.id),
    name: String(r.name),
    priceCents: Number(r.price_cents),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  }));
}

async function loadProductsPaginated(page: number, limit: number, offset: number): Promise<{
  data: Product[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}> {
  await ensureReady();
  const pg = getPgPool();
  
  // Deterministic ordering: ORDER BY created_at DESC, id DESC (prevents pagination inconsistencies)
  const dataResult = await pg.query(
    `SELECT id, name, price_cents, created_at, updated_at 
     FROM products 
     ORDER BY created_at DESC, id DESC 
     LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  
  // COUNT(*) optimization: For large tables, consider approximate counts or caching
  const countResult = await pg.query(`SELECT COUNT(*) as total FROM products`);
  const totalRow = countResult.rows[0] as { total?: string | number } | undefined;
  const total = Number(totalRow?.total || 0);
  const totalPages = Math.ceil(total / limit);
  
  const data = dataResult.rows.map((r: any) => ({
    id: String(r.id),
    name: String(r.name),
    priceCents: Number(r.price_cents),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  }));
  
  return {
    data,
    pagination: { page, limit, total, totalPages },
  };
}

async function loadProductsCursor(cursor: string | null, limit: number): Promise<{
  data: Product[];
  pagination: { cursor: string | null; limit: number; hasMore: boolean };
}> {
  await ensureReady();
  const pg = getPgPool();
  
  let query = `SELECT id, name, price_cents, created_at, updated_at 
               FROM products`;
  const params: unknown[] = [limit + 1]; // Fetch one extra to check hasMore
  
  if (cursor) {
    query += ` WHERE (created_at, id) < ($2::timestamptz, $3::uuid)`;
    const [cursorTime, cursorId] = cursor.split('|');
    params.push(cursorTime, cursorId);
  }
  
  query += ` ORDER BY created_at DESC, id DESC LIMIT $1`;
  
  const result = await pg.query(query, params);
  const rows = result.rows;
  const hasMore = rows.length > limit;
  const data = (hasMore ? rows.slice(0, limit) : rows).map((r: any) => ({
    id: String(r.id),
    name: String(r.name),
    priceCents: Number(r.price_cents),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  }));
  
  const lastItem = data.length > 0 ? data[data.length - 1] : null;
  const nextCursor = hasMore && lastItem
    ? `${lastItem.createdAt}|${lastItem.id}`
    : null;
  
  return {
    data,
    pagination: { cursor: nextCursor, limit, hasMore },
  };
}

async function loadProductByIdFromDb(id: string): Promise<Product | null> {
  await ensureReady();
  const pg = getPgPool();
  const result = await pg.query(
    `SELECT id, name, price_cents, created_at, updated_at FROM products WHERE id = $1`,
    [id],
  );
  if (result.rows.length === 0) return null;
  const r = result.rows[0] as any;
  return {
    id: String(r.id),
    name: String(r.name),
    priceCents: Number(r.price_cents),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

// GET /products with pagination support (page/limit or cursor)
app.get('/products', async (req: Request, res: Response) => {
  const query = (req as unknown as { query?: Record<string, unknown> }).query || {};
  const pid = process.pid;
  console.log(`Handled by instance: ${INSTANCE_ID}, PID: ${pid}`);
  
  // Support cursor pagination for deep pages
  if (query.cursor !== undefined) {
    const { cursor, limit } = parseCursorParams(req);
    const result = await loadProductsCursor(cursor, limit);
    return res.json({
      ...result,
      instance: { handledBy: INSTANCE_ID, pid },
    });
  }
  
  // Default: offset-based pagination
  const { page, limit, offset } = parsePaginationParams(req);
  
  // Validate pagination params
  if (page < 1 || limit < 1) {
    return res.status(400).json({ error: 'invalid_pagination', message: 'page and limit must be positive' });
  }
  if (limit > 1000) {
    return res.status(400).json({ error: 'invalid_pagination', message: 'limit cannot exceed 1000' });
  }
  
  const result = await loadProductsPaginated(page, limit, offset);
  res.json({
    ...result,
    instance: { handledBy: INSTANCE_ID, pid },
  });
});

app.get('/products/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  if (!id) return res.status(400).json({ error: 'missing_id' });
  const pid = process.pid;
  const product = await cacheAside<Product | null>(`products:${id}`, 60, () => loadProductByIdFromDb(id));
  if (product === null) return res.status(404).json({ error: 'not_found' });
  return res.json({
    ...product,
    instance: { handledBy: INSTANCE_ID, pid },
  });
});

// POST /products - Single product creation
app.post('/products', requireAuth(), async (req: Request, res: Response) => {
  // Check if bulk insert (array) or single insert (object)
  if (Array.isArray(req.body)) {
    // Bulk insert endpoint
    return handleBulkInsert(req, res);
  }
  
  if (!isCreateProductBody(req.body)) return res.status(400).json({ error: 'invalid_body' });

  await ensureReady();
  const pg = getPgPool();

  const createdAt = nowIso();
  const product: Product = {
    id: randomUUID(),
    name: req.body.name.trim(),
    priceCents: req.body.priceCents,
    createdAt,
    updatedAt: createdAt,
  };

  await pg.query(
    `
    INSERT INTO products (id, name, price_cents, stock, created_at, updated_at)
    VALUES ($1, $2, $3, $4, $5::timestamptz, $5::timestamptz)
  `,
    [product.id, product.name, product.priceCents, 0, product.createdAt],
  );

  // Critical: explicit invalidation on writes to prevent stale hot reads.
  await invalidate('products:all');
  res.status(201).json(product);
});

// Bulk insert handler with backpressure (chunking)
async function handleBulkInsert(req: Request, res: Response): Promise<Response | void> {
  if (!Array.isArray(req.body) || req.body.length === 0) {
    return res.status(400).json({ error: 'invalid_body', message: 'Expected array of products' });
  }
  
  // Backpressure: chunk large inserts (max 1000 per batch)
  const CHUNK_SIZE = 1000;
  const products = req.body as CreateProductBody[];
  
  if (products.length > CHUNK_SIZE) {
    return res.status(400).json({ 
      error: 'too_many_items', 
      message: `Maximum ${CHUNK_SIZE} products per request. Please split into multiple requests.` 
    });
  }
  
  // Validate all products
  for (const p of products) {
    if (!isCreateProductBody(p)) {
      return res.status(400).json({ error: 'invalid_body', message: 'All products must have name and priceCents' });
    }
  }
  
  await ensureReady();
  const pg = getPgPool();
  
  const createdAt = nowIso();
  const insertedIds: string[] = [];
  
  // Use transaction for atomicity (all-or-nothing)
  await pg.query('BEGIN');
  
  try {
    // Bulk insert with ON CONFLICT handling
    for (const p of products) {
      const id = randomUUID();
      await pg.query(
        `
        INSERT INTO products (id, name, price_cents, stock, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5::timestamptz, $5::timestamptz)
        ON CONFLICT (id) DO NOTHING
      `,
        [id, p.name.trim(), p.priceCents, 0, createdAt],
      );
      insertedIds.push(id);
    }
    
    await pg.query('COMMIT');
    
    // Invalidate cache
    await invalidate('products:all');
    
    res.status(201).json({
      inserted: insertedIds.length,
      ids: insertedIds,
    });
  } catch (error) {
    await pg.query('ROLLBACK');
    throw error;
  }
}

app.put('/products/:id', requireAuth(), async (req: Request, res: Response) => {
  if (!isUpdateProductBody(req.body)) return res.status(400).json({ error: 'invalid_body' });

  const { id } = req.params;
  if (!id) return res.status(400).json({ error: 'missing_id' });

  await ensureReady();
  const pg = getPgPool();

  const existing = await loadProductByIdFromDb(id);
  if (existing === null) return res.status(404).json({ error: 'not_found' });

  const updatedAt = nowIso();
  const updated: Product = {
    ...existing,
    name: req.body.name !== undefined ? req.body.name.trim() : existing.name,
    priceCents: req.body.priceCents !== undefined ? req.body.priceCents : existing.priceCents,
    updatedAt,
  };

  await pg.query(
    `
    UPDATE products
    SET name = $2, price_cents = $3, updated_at = $4::timestamptz
    WHERE id = $1
  `,
    [id, updated.name, updated.priceCents, updated.updatedAt],
  );

  await invalidate(['products:all', `products:${id}`]);
  return res.json(updated);
});

app.delete('/products/:id', requireAuth(), async (req: Request, res: Response) => {
  const { id } = req.params;
  if (!id) return res.status(400).json({ error: 'missing_id' });

  await ensureReady();
  const pg = getPgPool();
  const result = await pg.query(`DELETE FROM products WHERE id = $1`, [id]);
  if ((result as unknown as { rowCount?: number }).rowCount === 0) return res.status(404).json({ error: 'not_found' });

  await invalidate(['products:all', `products:${id}`]);
  return res.status(204).send();
});

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`product-service running on :${port}`));
