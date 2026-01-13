import { createHmac } from 'crypto';

type JwtHeader = { alg: 'HS256'; typ: 'JWT' };

export type JwtClaims = {
  sub: string;
  iat: number;
  exp: number;
};

function base64UrlEncode(input: string): string {
  // btoa is browser-only; in Node we can use Buffer.
  const b64 =
    (globalThis as unknown as { Buffer?: { from: (s: string) => { toString: (enc: string) => string } } }).Buffer?.from(
      input,
    ).toString('base64') ?? input;
  return b64.replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const pad = '='.repeat((4 - (input.length % 4)) % 4);
  const b64 = (input + pad).replace(/-/g, '+').replace(/_/g, '/');
  const out =
    (globalThis as unknown as { Buffer?: { from: (s: string, enc: string) => { toString: () => string } } }).Buffer?.from(
      b64,
      'base64',
    ).toString() ?? b64;
  return out;
}

function sign(data: string, secret: string): string {
  const b64 = createHmac('sha256', secret).update(data).digest('base64');
  return b64.replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

export function signJwt(sub: string, opts?: { secret?: string; ttlSeconds?: number; nowSeconds?: number }): string {
  const secret = opts?.secret ?? process.env.JWT_SECRET ?? 'dev-secret';
  const ttl = opts?.ttlSeconds ?? 60 * 60; // 1h
  const now = opts?.nowSeconds ?? Math.floor(Date.now() / 1000);

  const header: JwtHeader = { alg: 'HS256', typ: 'JWT' };
  const claims: JwtClaims = { sub, iat: now, exp: now + ttl };

  const h = base64UrlEncode(JSON.stringify(header));
  const p = base64UrlEncode(JSON.stringify(claims));
  const toSign = `${h}.${p}`;
  const sig = sign(toSign, secret);
  return `${toSign}.${sig}`;
}

export function verifyJwt(token: string, opts?: { secret?: string; nowSeconds?: number }): JwtClaims {
  const secret = opts?.secret ?? process.env.JWT_SECRET ?? 'dev-secret';
  const now = opts?.nowSeconds ?? Math.floor(Date.now() / 1000);

  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('invalid_token');

  const [h, p, s] = parts;
  const expected = sign(`${h}.${p}`, secret);
  if (expected !== s) throw new Error('invalid_signature');

  const claims = JSON.parse(base64UrlDecode(p)) as JwtClaims;
  if (typeof claims.sub !== 'string') throw new Error('invalid_claims');
  if (typeof claims.exp !== 'number') throw new Error('invalid_claims');
  if (claims.exp <= now) throw new Error('token_expired');

  return claims;
}



