
import express, { type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import { loggingMiddleware } from '../../../libs/logging/middleware';
import { metricsHandler, metricsMiddleware } from '../../../libs/metrics/middleware';
import { signJwt } from '../../../libs/security/jwt';
import { withTrace } from '../../../libs/tracing/trace';
import { ensureDbSchema } from '../../../libs/db/schema';
import { getPgPool, waitForPostgres } from '../../../libs/db/postgres';

const app = express();
app.use(express.json());
app.use(withTrace);
app.use(loggingMiddleware('auth-service'));
app.use(metricsMiddleware('auth-service'));

app.get('/health', (_req: Request, res: Response) =>
  res.json({ service: 'auth-service', status: 'ok' }),
);

app.get('/metrics', metricsHandler);

async function ensureReady(): Promise<void> {
  await waitForPostgres();
  await ensureDbSchema();
}

type TokenBody = { userId: string };
function isTokenBody(body: unknown): body is TokenBody {
  if (typeof body !== 'object' || body === null) return false;
  const b = body as Record<string, unknown>;
  return typeof b.userId === 'string';
}

// Minimal token minting endpoint for learning/testing.
app.post('/token', (req: Request, res: Response) => {
  if (!isTokenBody(req.body)) return res.status(400).json({ error: 'invalid_body' });
  const token = signJwt(req.body.userId);
  res.json({ token });
});

type LoginBody = { email: string; password: string };
function isLoginBody(body: unknown): body is LoginBody {
  if (typeof body !== 'object' || body === null) return false;
  const b = body as Record<string, unknown>;
  return typeof b.email === 'string' && typeof b.password === 'string';
}

app.post('/login', async (req: Request, res: Response) => {
  if (!isLoginBody(req.body)) return res.status(400).json({ error: 'invalid_body' });

  await ensureReady();
  const db = getPgPool();

  const email = req.body.email.trim().toLowerCase();
  const password = req.body.password;

  const result = await db.query(`SELECT id, password_hash, role FROM users WHERE email = $1`, [email]);
  if (result.rows.length === 0) return res.status(401).json({ error: 'invalid_credentials' });

  const row = result.rows[0] as any;
  const userId = String(row.id);
  const passwordHash = String(row.password_hash);

  const ok = await new Promise<boolean>((resolve, reject) => {
    bcrypt.compare(password, passwordHash, (err: unknown, same: boolean) => {
      if (err) reject(err);
      else resolve(Boolean(same));
    });
  });
  if (!ok) return res.status(401).json({ error: 'invalid_credentials' });

  // JWT contains `sub` only in this codebase; keep it simple for the demo.
  const token = signJwt(userId);
  res.json({ token, userId, role: String(row.role) });
});

const port = Number(process.env.PORT ?? 3006);
app.listen(port, () => console.log(`auth-service running on :${port}`));
