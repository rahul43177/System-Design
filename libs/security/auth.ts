import type { NextFunction, Request, Response } from 'express';
import { verifyJwt } from './jwt';

export type AuthedRequest = Request & { user: { sub: string } };

function getAuthHeader(req: Request): string | null {
  const h = req.headers?.authorization;
  if (typeof h === 'string') return h;
  if (Array.isArray(h) && typeof h[0] === 'string') return h[0];
  return null;
}

export function requireAuth() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = getAuthHeader(req);
    if (!header || !header.startsWith('Bearer ')) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }

    const token = header.slice('Bearer '.length).trim();
    try {
      const claims = verifyJwt(token);
      (req as AuthedRequest).user = { sub: claims.sub };
      next();
    } catch {
      res.status(401).json({ error: 'unauthorized' });
    }
  };
}