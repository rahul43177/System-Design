import { redis } from '../redis/redisClient';

export type StoredOrder = {
  id: string;
  productId: string;
  quantity: number;
  createdAt: string;
  processedAt: string;
};

const ORDERS_LIST_KEY = 'orders:all';

function safeJsonParse<T>(value: string): T | null {
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

export async function saveProcessedOrder(order: StoredOrder): Promise<void> {
  // Keep it long enough for learning / UI inspection.
  await redis.set(`order:${order.id}`, JSON.stringify(order), 'EX', 60 * 60 * 24 * 7);
  await (redis as unknown as { rpush: (key: string, value: string) => Promise<number> }).rpush(ORDERS_LIST_KEY, order.id);
}

export async function listProcessedOrders(limit = 100): Promise<StoredOrder[]> {
  const ids = (await (redis as unknown as {
    lrange: (key: string, start: number, stop: number) => Promise<string[]>;
  }).lrange(ORDERS_LIST_KEY, -limit, -1)) as string[];

  const values = await Promise.all(ids.map((id) => redis.get(`order:${id}`)));
  const orders: StoredOrder[] = [];
  for (const v of values) {
    if (!v) continue;
    const parsed = safeJsonParse<StoredOrder>(v);
    if (parsed) orders.push(parsed);
  }
  return orders;
}



