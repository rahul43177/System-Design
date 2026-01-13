
import { useEffect, useState } from 'react';

type Product = {
  id: string;
  name: string;
  priceCents?: number;
};

// L1 memory cache (clears on refresh). Keeps the browser from spamming the backend/Redis on re-renders.
let productsMemoryCache: Product[] | null = null;
let productsInFlight: Promise<Product[]> | null = null;

async function fetchProductsL1(): Promise<Product[]> {
  if (productsMemoryCache !== null) return productsMemoryCache;
  if (productsInFlight !== null) return productsInFlight;

  productsInFlight = fetch('/products')
    .then((r) => {
      if (!r.ok) throw new Error(`Failed to load products: ${r.status}`);
      return r.json() as Promise<{ data: Product[]; pagination: unknown }>;
    })
    .then((response) => {
      productsMemoryCache = response.data;
      return response.data;
    })
    .finally(() => {
      productsInFlight = null;
    });

  return productsInFlight;
}

async function fetchOrders(): Promise<Order[]> {
  const r = await fetch('/orders');
  if (!r.ok) throw new Error(`Failed to load orders: ${r.status}`);
  return r.json() as Promise<Order[]>;
}

type CheckoutResult = { orderId: string };
type AsyncOrderResult = { orderId: string };

type Order = {
  orderId: string;
  productId: string;
  quantity: number;
  status: string;
  reservationId?: string | null;
  paymentId?: string | null;
  createdAt: string;
  updatedAt: string;
};

const TOKEN_STORAGE = 'auth:token';

function getToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE);
}

function setToken(token: string): void {
  localStorage.setItem(TOKEN_STORAGE, token);
}

async function mintToken(userId: string): Promise<string> {
  const r = await fetch('/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId }),
  });
  if (!r.ok) throw new Error(`Failed to mint token: ${r.status}`);
  const data = (await r.json()) as { token: string };
  setToken(data.token);
  return data.token;
}

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Place order with idempotency key scoped to this request attempt.
 * Key is generated ONCE and reused for retries (in-memory, not localStorage).
 * After success or final failure, the key is discarded.
 */
async function placeOrder(orderPayload: { productId: string; quantity: number }): Promise<CheckoutResult> {
  // Generate key ONCE at the start of the request attempt
  const idempotencyKey = crypto.randomUUID();

  try {
    return await sendOrder(orderPayload, idempotencyKey);
  } catch (e) {
    return handleRetry(orderPayload, idempotencyKey);
  }
}

/**
 * Send order request with timeout.
 * Browser aborts after timeout, but key remains in function scope.
 */
async function sendOrder(
  payload: { productId: string; quantity: number },
  key: string,
): Promise<CheckoutResult> {
  const timeoutMs = 5_000;
  const r = await fetchWithTimeout(
    '/checkout',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'Idempotency-Key': key,
        ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}),
      },
      body: JSON.stringify(payload),
    },
    timeoutMs,
  );

  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(`Checkout failed: ${r.status} ${text}`);
  }

  return (await r.json()) as CheckoutResult;
}

/**
 * Retry with SAME key after timeout/failure.
 * Key is still in function scope from placeOrder().
 */
async function handleRetry(
  payload: { productId: string; quantity: number },
  key: string,
): Promise<CheckoutResult> {
  let attempt = 1;
  const maxAttempts = 3;

  while (attempt <= maxAttempts) {
    try {
      // Retry with same key and same payload
      const r = await fetch('/checkout', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'Idempotency-Key': key,
          ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      if (!r.ok) {
        const text = await r.text().catch(() => '');
        throw new Error(`Checkout failed: ${r.status} ${text}`);
      }

      return (await r.json()) as CheckoutResult;
    } catch (e: unknown) {
      if (attempt >= maxAttempts) throw e;
      // Exponential backoff
      await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
      attempt += 1;
    }
  }

  throw new Error('Max retries exceeded');
}

/**
 * Legacy function for backward compatibility with timeout simulation.
 * Uses the same in-memory key pattern.
 */
async function checkoutWithRetry(args: {
  productId: string;
  quantity: number;
  simulateTimeoutOnce: boolean;
}): Promise<CheckoutResult> {
  // Generate key ONCE - kept in memory for retries
  const idempotencyKey = crypto.randomUUID();
  let attempt = 0;
  let simulateLeft = args.simulateTimeoutOnce ? 1 : 0;

  // Same Idempotency-Key for all retries until success/failure
  // Key lives in function scope (memory), not localStorage
  // eslint-disable-next-line no-constant-condition
  while (true) {
    attempt += 1;
    const timeoutMs = simulateLeft > 0 ? 1 : 5_000;
    if (simulateLeft > 0) simulateLeft -= 1;

    try {
      const r = await fetchWithTimeout(
        '/checkout',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'Idempotency-Key': idempotencyKey,
            ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}),
          },
          body: JSON.stringify({ productId: args.productId, quantity: args.quantity }),
        },
        timeoutMs,
      );

      if (!r.ok) {
        const text = await r.text().catch(() => '');
        throw new Error(`Checkout failed: ${r.status} ${text}`);
      }

      const data = (await r.json()) as CheckoutResult;
      // Success => key is discarded (out of scope)
      return data;
    } catch (e: unknown) {
      // Network failure / timeout => retry with SAME key (still in scope)
      if (attempt >= 3) throw e;
      await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
    }
  }
}

export default function App() {
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [checkoutStatus, setCheckoutStatus] = useState<string | null>(null);
  const [simulateTimeoutOnce, setSimulateTimeoutOnce] = useState(false);
  const [asyncStatus, setAsyncStatus] = useState<string | null>(null);
  const [asyncFail, setAsyncFail] = useState(false);
  const [asyncFailTimes, setAsyncFailTimes] = useState<number>(0);
  const [userId, setUserId] = useState('demo-user');
  const [tokenStatus, setTokenStatus] = useState<string | null>(getToken() ? 'token loaded' : null);
  const [ordersLoading, setOrdersLoading] = useState(false);

  useEffect(() => {
    fetchProductsL1()
      .then(setProducts)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Unknown error'));
  }, []);

  useEffect(() => {
    setOrdersLoading(true);
    fetchOrders()
      .then(setOrders)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Unknown error'))
      .finally(() => setOrdersLoading(false));
  }, []);

  async function refreshOrders(): Promise<void> {
    setOrdersLoading(true);
    try {
      const updatedOrders = await fetchOrders();
      setOrders(updatedOrders);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Unknown error');
    } finally {
      setOrdersLoading(false);
    }
  }

  async function onBuy(productId: string): Promise<void> {
    setCheckoutStatus('Checking out...');
    setError(null);
    try {
      const result = await checkoutWithRetry({ productId, quantity: 1, simulateTimeoutOnce });
      setCheckoutStatus(`Success! orderId=${result.orderId}`);
      setSimulateTimeoutOnce(false);
      // Refresh orders after successful checkout
      await refreshOrders();
    } catch (e: unknown) {
      setCheckoutStatus(null);
      setError(e instanceof Error ? e.message : 'Unknown error');
    }
  }

  async function onCreateAsyncOrder(productId: string): Promise<void> {
    setAsyncStatus('Publishing order.created...');
    setError(null);
    try {
      const body: Record<string, unknown> = { productId, quantity: 1 };
      if (asyncFail) body.fail = true;
      if (!asyncFail && asyncFailTimes > 0) body.failTimes = asyncFailTimes;

      const r = await fetch('/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error(`POST /orders failed: ${r.status}`);

      const data = (await r.json()) as AsyncOrderResult;
      setAsyncStatus(`Published. orderId=${data.orderId}`);
      // Refresh orders after creating async order (wait a bit for worker to process)
      setTimeout(() => {
        void refreshOrders();
      }, 2000);
    } catch (e: unknown) {
      setAsyncStatus(null);
      setError(e instanceof Error ? e.message : 'Unknown error');
    }
  }

  return (
    <>
      <h1>System Design Store</h1>
      {error ? <pre>{error}</pre> : null}

      <div style={{ border: '1px solid #ddd', padding: 12, marginBottom: 12 }}>
        <h2>Auth (JWT)</h2>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input value={userId} onChange={(e: { target: { value: string } }) => setUserId(e.target.value)} />
          <button
            type="button"
            onClick={() => {
              setTokenStatus('minting...');
              mintToken(userId)
                .then(() => setTokenStatus('token minted'))
                .catch((e: unknown) => setTokenStatus(e instanceof Error ? e.message : 'failed'));
            }}
          >
            Mint token
          </button>
          {tokenStatus ? <span>{tokenStatus}</span> : null}
        </div>
        <div style={{ marginTop: 8, fontSize: 12 }}>
          Write APIs require <code>Authorization: Bearer &lt;jwt&gt;</code>.
        </div>
      </div>
      <label style={{ display: 'block', marginBottom: 12 }}>
        <input
          type="checkbox"
          checked={simulateTimeoutOnce}
          onChange={(e: { target: { checked: boolean } }) => setSimulateTimeoutOnce(e.target.checked)}
        />
        Simulate one network timeout on next checkout (tests retry + idempotency)
      </label>

      {checkoutStatus ? <pre>{checkoutStatus}</pre> : null}

      <div style={{ border: '1px solid #ddd', padding: 12, marginBottom: 12 }}>
        <h2>Async Orders (RabbitMQ)</h2>
        <label style={{ display: 'block', marginBottom: 8 }}>
          <input
            type="checkbox"
            checked={asyncFail}
            onChange={(e: { target: { checked: boolean } }) => setAsyncFail(e.target.checked)}
          />
          Always fail (drives to DLQ after retries)
        </label>
        <label style={{ display: 'block', marginBottom: 8 }}>
          Fail N times then succeed:{' '}
          <input
            type="number"
            min={0}
            value={asyncFailTimes}
            onChange={(e: { target: { value: string } }) => setAsyncFailTimes(Number(e.target.value))}
            disabled={asyncFail}
          />
        </label>
        {asyncStatus ? <pre>{asyncStatus}</pre> : null}
      </div>

      {products.map((p) => (
        <div key={p.id} style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 8 }}>
          <div style={{ flex: 1 }}>{p.name}</div>
          <button type="button" onClick={() => void onBuy(p.id)}>
            Buy
          </button>
          <button type="button" onClick={() => void onCreateAsyncOrder(p.id)}>
            Create async order
          </button>
        </div>
      ))}

      <div style={{ border: '1px solid #ddd', padding: 12, marginTop: 24 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h2>Orders ({orders.length})</h2>
          <button type="button" onClick={() => void refreshOrders()} disabled={ordersLoading}>
            {ordersLoading ? 'Loading...' : 'Refresh'}
          </button>
        </div>
        {ordersLoading && orders.length === 0 ? (
          <div>Loading orders...</div>
        ) : orders.length === 0 ? (
          <div style={{ color: '#666', fontStyle: 'italic' }}>No orders yet. Create an order to see it here.</div>
        ) : (
          <div style={{ maxHeight: '400px', overflowY: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
              <thead>
                <tr style={{ borderBottom: '2px solid #ddd', textAlign: 'left' }}>
                  <th style={{ padding: '8px' }}>Order ID</th>
                  <th style={{ padding: '8px' }}>Product ID</th>
                  <th style={{ padding: '8px' }}>Quantity</th>
                  <th style={{ padding: '8px' }}>Status</th>
                  <th style={{ padding: '8px' }}>Created At</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.orderId} style={{ borderBottom: '1px solid #eee' }}>
                    <td style={{ padding: '8px', fontFamily: 'monospace', fontSize: '12px' }}>
                      {order.orderId.substring(0, 8)}...
                    </td>
                    <td style={{ padding: '8px', fontFamily: 'monospace', fontSize: '12px' }}>
                      {order.productId.substring(0, 8)}...
                    </td>
                    <td style={{ padding: '8px' }}>{order.quantity}</td>
                    <td style={{ padding: '8px' }}>
                      <span
                        style={{
                          padding: '2px 8px',
                          borderRadius: '4px',
                          backgroundColor:
                            order.status === 'PROCESSED'
                              ? '#d4edda'
                              : order.status === 'FAILED'
                                ? '#f8d7da'
                                : order.status === 'CONFIRMED'
                                  ? '#cce5ff'
                                  : '#fff3cd',
                          color:
                            order.status === 'PROCESSED'
                              ? '#155724'
                              : order.status === 'FAILED'
                                ? '#721c24'
                                : order.status === 'CONFIRMED'
                                  ? '#004085'
                                  : '#856404',
                        }}
                      >
                        {order.status}
                      </span>
                    </td>
                    <td style={{ padding: '8px', fontSize: '12px', color: '#666' }}>
                      {new Date(order.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
