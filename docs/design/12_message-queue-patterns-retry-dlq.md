# System Design Concept — Message Queue Patterns (Retry, DLQ)

## How to Test Retry & Dead-Letter Queue

This guide shows **exactly how to test** retry mechanisms and dead-letter queue patterns.

---

## 🧪 Testing Overview

**What we're testing**: Retry logic with exponential backoff and dead-letter queue for failed messages after max retries.

**Code Locations**:
- Retry logic: `workers/projection-worker/src/index.ts`
- DLQ: `libs/messaging/orderTopology.ts`

---

## ✅ Test Scenario 1: Successful Retry

### Backend Testing

**Step 1**: Start services
```bash
docker compose up -d rabbitmq postgres
npm run dev:projection-worker
```

**Step 2**: Create order that fails once then succeeds
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

# Create order with failTimes=1 (fails once, then succeeds)
curl -X POST http://localhost:8081/orders \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1,\"failTimes\":1}"
```

**Step 3**: Verify retry and success
```bash
# Check worker logs - should show retry, then success
# Check read model - should eventually show order
sleep 3
curl http://localhost:3005/orders | jq '.[0]'
```

**Expected**: Message retried once, then succeeds

---

## ✅ Test Scenario 2: Max Retries → DLQ

### Backend Testing

**Step 1**: Create order that always fails
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

curl -X POST http://localhost:8081/orders \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1,\"fail\":true}"
```

**Step 2**: Wait for retries (max 3)
```bash
sleep 5
```

**Step 3**: Verify message in DLQ
```bash
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_queues
# Should show messages in order.projection.dlq
```

**Expected**: Message moved to DLQ after 3 retries

---

## ✅ Test Scenario 3: Retry Count Tracking

### Backend Testing

**Step 1**: Create failing order
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

curl -X POST http://localhost:8081/orders \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1,\"fail\":true}"
```

**Step 2**: Check message headers
```bash
# Worker logs show retry count in headers
# x-retries: 0, 1, 2, then DLQ
```

**Expected**: Retry count incremented in message headers

---

## ✅ Test Scenario 4: Frontend Retry Simulation

### Frontend Testing

**Step 1**: Open frontend
```bash
npm run dev:frontend
# Open http://localhost:3000
```

**Step 2**: Enable "Always fail" checkbox
- This sends order that always fails

**Step 3**: Click "Create async order"
- Order created
- Worker retries 3 times
- Message moves to DLQ

**Step 4**: Check DLQ
```bash
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_queues
# Should show message in DLQ
```

**Expected**: Frontend can trigger DLQ scenario

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Temporary failure | Fail once | Retry succeeds |
| Permanent failure | Always fail | Moved to DLQ after 3 retries |
| Retry count limit | Max 3 retries | DLQ after limit |
| Worker restart | Restart during retry | Retry continues |

---

## 📊 Verification Checklist

- [ ] Retry works for temporary failures
- [ ] Max retries enforced (3)
- [ ] DLQ receives failed messages
- [ ] Retry count tracked in headers
- [ ] Frontend can trigger retry scenarios

---

## 🐛 Debugging Tips

### Check DLQ
```bash
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_queues name messages
# Look for: order.projection.dlq
```

### Monitor Retries
```bash
npm run dev:projection-worker
# Check logs for retry count and DLQ messages
```

---

## 📝 Code References

- **Retry logic**: `workers/projection-worker/src/index.ts` (lines 124-144)
- **DLQ config**: `libs/messaging/orderTopology.ts`

---

**Next**: Test Retry Mechanisms (file 13)





Reviewing the event-worker code to see what happens after consuming messages:


[2 tools called]

Explaining what happens after consuming messages from the queue, step by step:


[1 tool called]

## Message consumption flow — step by step

What happens after consuming a message from the `order.main` queue:

### 1. Message parsing (Lines 93-104)
```typescript
const raw = msg.content.toString();
const event = safeJsonParse<OrderCreatedEvent>(raw);
```
- Converts Buffer to string
- Parses JSON to `OrderCreatedEvent`
- If parsing fails → send to DLQ (poison message)

### 2. Duplicate detection (Lines 106-115)
```typescript
const eventId = getEventId(msg);
if (eventId) {
  const dup = await isDuplicate(eventId);
  if (dup) {
    console.log(`[worker] duplicate event ignored`);
    ch.ack(msg);  // Acknowledge and skip processing
    return;
  }
}
```
- Extracts `eventId` from message headers
- Checks Redis for duplicate processing
- If duplicate → acknowledge and skip (idempotency)

### 3. Business logic execution (Lines 117-123)
```typescript
try {
  if (await shouldFail(event)) throw new Error('simulated_failure');
  
  await markOrderStatus(event.orderId, 'PROCESSED');
  
  console.log(`[worker] processed orderId=${event.orderId}`);
  ch.ack(msg);  // Success: acknowledge message
}
```
- Updates order status to `'PROCESSED'` in the database
- Acknowledges the message (removes from queue)

### 4. Error handling — retry logic (Lines 124-150)

#### Scenario A: Max retries reached (≥3) → DLQ
```typescript
if (nextRetries >= 3) {
  await markOrderStatus(event.orderId, 'FAILED');
  ch.sendToQueue(ORDER_QUEUE_DLQ, msg.content, {...});
  ch.ack(msg);  // Remove from main queue
  return;
}
```
- Marks order as `'FAILED'` in DB
- Sends to Dead Letter Queue (DLQ)
- Acknowledges original message

#### Scenario B: Transient failure (<3 retries) → Retry queue
```typescript
ch.sendToQueue(ORDER_QUEUE_RETRY, msg.content, {
  headers: { 'x-retries': nextRetries },
});
ch.ack(msg);  // Remove from main queue
```
- Sends to retry queue with incremented retry count
- Retry queue has TTL=5s, then dead-letters back to main queue
- Acknowledges original message

---

## Complete flow diagram

```
Message Consumed from order.main
         │
         ▼
    Parse JSON
         │
         ├─→ Parse fails? ──→ Send to DLQ ──→ ACK
         │
         ▼
    Check Duplicate (Redis)
         │
         ├─→ Duplicate? ──→ ACK (skip processing)
         │
         ▼
    Execute Business Logic
         │
         ├─→ Success ──→ Update DB: status='PROCESSED' ──→ ACK
         │
         └─→ Failure ──→ Check Retry Count
                          │
                          ├─→ Retries >= 3 ──→ Update DB: status='FAILED' ──→ Send to DLQ ──→ ACK
                          │
                          └─→ Retries < 3 ──→ Send to RETRY queue (TTL=5s) ──→ ACK
```

---

## Concepts demonstrated

1. Idempotency: Redis check prevents duplicate processing
2. Retry mechanism: Transient failures go to retry queue
3. Dead Letter Queue: Poison messages (max retries) go to DLQ
4. Database updates: Order status reflects processing state
5. Message acknowledgment: ACK only after successful processing or routing

---

## Database operations

The worker updates the `orders` table:
- Success: `status = 'PROCESSED'`
- Failure (max retries): `status = 'FAILED'`

This keeps the database in sync with message processing.

Should I explain any part in more detail?




Checking what the projection-worker does with messages from the `order.projection` queue:


[3 tools called]

Checking what `applyProjection` does to update the read model:


[2 tools called]

Explaining what happens with the `order.projection` queue — this implements CQRS (Command Query Responsibility Segregation):


[1 tool called]

## What happens with `order.projection` queue — CQRS pattern

The `order.projection` queue implements CQRS (Command Query Responsibility Segregation), maintaining a separate read model optimized for queries.

---

## Architecture overview

```
┌─────────────────┐
│  order.exchange │
│  (publishes)    │
└────────┬─────────┘
         │
         ├──────────────────┬──────────────────┐
         │                  │                  │
         ▼                  ▼                  ▼
   order.main         order.projection    (other queues)
   (event-worker)     (projection-worker)
         │                  │
         ▼                  ▼
   orders table      order_read_model
   (Write Model)     (Read Model)
```

---

## Queue bindings

The `order.projection` queue is bound to multiple routing keys:

```typescript
// From orderTopology.ts (lines 45-48)
await ch.bindQueue(ORDER_QUEUE_PROJECTION, ORDER_EXCHANGE, ORDER_ROUTING_KEY_CREATED);    // order.created
await ch.bindQueue(ORDER_QUEUE_PROJECTION, ORDER_EXCHANGE, ORDER_ROUTING_KEY_CONFIRMED);  // order.confirmed
await ch.bindQueue(ORDER_QUEUE_PROJECTION, ORDER_EXCHANGE, ORDER_ROUTING_KEY_FAILED);    // order.failed
```

It receives all order lifecycle events.

---

## Projection worker flow

### Step 1: Message parsing (Lines 58-76)
```typescript
const raw = msg.content.toString();
const payload = safeJsonParse<any>(raw);
const eventType = msg?.properties?.type ?? payload?.eventType;
```
- Extracts event type from message properties or payload
- If no event type → send to DLQ

### Step 2: Event transformation (Lines 78-106)
```typescript
const event: OrderEvent | null =
  eventType === 'order.created' ? { ... }
  eventType === 'order.confirmed' ? { ... }
  eventType === 'order.failed' ? { ... }
```
- Normalizes different event formats into a standard `OrderEvent` type
- Handles field name variations (`orderId` vs `order_id`)

### Step 3: Idempotency check (Lines 118-120)
```typescript
await withTx(async (tx) => {
  await applyProjection(event, tx);
});
```

Inside `applyProjection`:
```typescript
const shouldApply = await tryMarkProcessed(tx, event.eventId);
if (!shouldApply) return; // duplicate - skip processing
```
- Checks `projection_processed_events` table
- Prevents duplicate processing (idempotent)

### Step 4: Apply projection — update read model (Lines 37-81 in applyProjection.ts)

#### For `order.created`:
```typescript
INSERT INTO order_read_model (order_id, product_id, quantity, status, created_at, updated_at)
VALUES ($1, $2, $3, $4, $5::timestamptz, NOW())
ON CONFLICT (order_id) DO UPDATE SET ...
```
- Creates a new read model record
- Status: `'CREATED'`

#### For `order.confirmed`:
```typescript
UPDATE order_read_model
SET status = 'CONFIRMED',
    reservation_id = COALESCE($3, reservation_id),
    payment_id = COALESCE($4, payment_id),
    updated_at = NOW()
WHERE order_id = $1
```
- Updates status to `'CONFIRMED'`
- Adds reservation and payment IDs

#### For `order.failed`:
```typescript
UPDATE order_read_model
SET status = 'FAILED', updated_at = NOW()
WHERE order_id = $1
```
- Updates status to `'FAILED'`

### Step 5: Error handling — retry logic (Lines 123-144)
- Retries < 3: Send to `order.projection.retry` (TTL=5s, then back to projection queue)
- Retries ≥ 3: Send to `order.projection.dlq` (poison message)

---

## Why CQRS?

### Write model (`orders` table)
- Updated by event-worker
- Optimized for writes
- Can have complex structure

### Read model (`order_read_model` table)
- Updated by projection-worker
- Optimized for queries
- Denormalized for fast reads
- Used by `order-query-service` for API queries

---

## Complete flow example

```
1. Checkout API called
   ↓
2. Order created → Outbox event inserted
   ↓
3. Outbox worker publishes to order.exchange (routing: order.created)
   ↓
4. Messages go to TWO queues:
   ├─→ order.main (event-worker)
   │   └─→ Updates orders table: status='CREATED'
   │
   └─→ order.projection (projection-worker)
       └─→ Updates order_read_model: status='CREATED'
   ↓
5. Later: Order confirmed → order.confirmed event
   ↓
6. Projection worker updates order_read_model: status='CONFIRMED'
   ↓
7. Query service reads from order_read_model (fast, optimized)
```

---

## Benefits

1. Separation of concerns: Write and read models are independent
2. Performance: Read model optimized for queries (no joins needed)
3. Scalability: Can scale read and write independently
4. Event replay: Can rebuild read model from events
5. Idempotency: Safe to replay events (duplicate detection)

---

## Database tables involved

1. `orders` (Write Model) — Updated by event-worker
2. `order_read_model` (Read Model) — Updated by projection-worker
3. `projection_processed_events` — Tracks processed events (idempotency)

The projection worker maintains the read model asynchronously, keeping it in sync with events while allowing the query service to read from an optimized table.