import type { PgClientLike } from '../db/postgres';
import { applyProjection, type OrderEvent } from './applyProjection';

/**
 * Backwards-compatible wrapper for the CQRS projection logic.
 * Prefer `applyProjection(event, tx)` directly.
 */
export async function updateReadModel(event: OrderEvent, tx: PgClientLike): Promise<void> {
  return applyProjection(event, tx);
}