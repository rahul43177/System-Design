import amqp from 'amqplib';

const rabbitUrl = process.env.RABBITMQ_URL ?? 'amqp://rabbitmq';

let connectionPromise: Promise<unknown> | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function connectWithRetry(opts?: { timeoutMs?: number; intervalMs?: number }): Promise<unknown> {
  const timeoutMs = opts?.timeoutMs ?? 60_000;
  const intervalMs = opts?.intervalMs ?? 1_000;
  const start = Date.now();

  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      return await amqp.connect(rabbitUrl);
    } catch (err: unknown) {
      if (Date.now() - start >= timeoutMs) throw err;
      await sleep(intervalMs);
    }
  }
}

export async function getChannel(): Promise<unknown> {
  if (!connectionPromise) {
    connectionPromise = connectWithRetry();
    // If the initial connect fails, don't cache the rejected promise forever.
    connectionPromise.catch(() => {
      connectionPromise = null;
    });
  }
  const conn = (await connectionPromise) as { createChannel: () => Promise<unknown> };
  return conn.createChannel();
}

export async function getConfirmChannel(): Promise<unknown> {
  if (!connectionPromise) {
    connectionPromise = connectWithRetry();
    // If the initial connect fails, don't cache the rejected promise forever.
    connectionPromise.catch(() => {
      connectionPromise = null;
    });
  }
  const conn = (await connectionPromise) as { createConfirmChannel: () => Promise<unknown> };
  return conn.createConfirmChannel();
}