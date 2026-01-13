export type OrderEventRecord = {
  id: string;
  aggregateType: 'order';
  aggregateId: string;
  version: number;
  eventType: 'order.created' | 'order.confirmed' | 'order.failed';
  payload: any;
  createdAt: string;
};

export type OrderState = {
  id: string;
  version: number;
  status: 'CREATED' | 'CONFIRMED' | 'FAILED';
  productId?: string;
  quantity?: number;
  reservationId?: string;
  paymentId?: string;
  createdAt?: string;
};

export function rebuildOrder(events: readonly OrderEventRecord[]): OrderState {
  let state: OrderState | null = null;

  for (const e of events) {
    if (e.eventType === 'order.created') {
      state = {
        id: e.aggregateId,
        version: e.version,
        status: 'CREATED',
        productId: String(e.payload.productId),
        quantity: Number(e.payload.quantity),
        createdAt: String(e.payload.createdAt),
      };
      continue;
    }

    if (!state) {
      // Ignore events until created exists (keeps replay robust for partially-migrated data).
      continue;
    }

    if (e.eventType === 'order.confirmed') {
      state = {
        ...state,
        version: e.version,
        status: 'CONFIRMED',
        reservationId: e.payload.reservationId ? String(e.payload.reservationId) : state.reservationId,
        paymentId: e.payload.paymentId ? String(e.payload.paymentId) : state.paymentId,
      };
      continue;
    }

    if (e.eventType === 'order.failed') {
      state = { ...state, version: e.version, status: 'FAILED' };
      continue;
    }
  }

  // If no events exist, return a "zero" state.
  return (
    state ?? {
      id: '',
      version: 0,
      status: 'FAILED',
    }
  );
}



