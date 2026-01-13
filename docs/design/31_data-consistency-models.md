# System Design Concept — Data Consistency Models

## How to Test Data Consistency Models

This guide shows **exactly how to test** different consistency models - strong consistency for writes, eventual consistency for reads.

---

## 🧪 Testing Overview

**What we're testing**: Strong consistency for transactional writes (orders), eventual consistency for read models (CQRS projections).

**Code Locations**:
- Strong consistency: `services/order-service/src/server.ts` (transactions)
- Eventual consistency: `workers/projection-worker/src/index.ts` (read model updates)

---

## ✅ Test Scenario 1: Strong Consistency (Write Path)

### Backend Testing

**Step 1**: Start services
```bash
docker compose up -d postgres redis rabbitmq
npm run dev:order
```

**Step 2**: Create order (transaction)
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
ORDER_ID=$(curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}" | jq -r .orderId)
```

**Step 3**: Verify transaction atomicity
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> BEGIN;
> SELECT * FROM orders WHERE id = '$ORDER_ID';
> SELECT * FROM outbox WHERE aggregate_id = '$ORDER_ID';
> COMMIT;
# Both should exist (atomic transaction)
```

**Expected Result**:
- Order and outbox event written atomically
- Both succeed or both fail
- Strong consistency guaranteed

---

## ✅ Test Scenario 2: Eventual Consistency (Read Model)

### Backend Testing

**Step 1**: Create order
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
ORDER_ID=$(curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}" | jq -r .orderId)
```

**Step 2**: Immediately query read model
```bash
curl http://localhost:3005/orders | jq ".[] | select(.orderId == \"$ORDER_ID\")"
# May not exist yet (eventual consistency)
```

**Step 3**: Wait for projection worker
```bash
sleep 2
npm run dev:projection-worker
```

**Step 4**: Verify read model updated
```bash
curl http://localhost:3005/orders | jq ".[] | select(.orderId == \"$ORDER_ID\")"
# Should now exist (eventually consistent)
```

**Expected Result**:
- Write model updated immediately (strong consistency)
- Read model updated asynchronously (eventual consistency)
- Delay expected and acceptable

---

## ✅ Test Scenario 3: Duplicate Event Handling (Idempotency)

### Backend Testing

**Step 1**: Create order
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
```

**Step 2**: Simulate duplicate event
```bash
# Publish same event twice (simulate retry)
# Check event store for duplicate events
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT COUNT(*) FROM event_store WHERE aggregate_id = '$ORDER_ID';
# Should show only one event per version
```

**Step 3**: Verify idempotent projection
```bash
# Projection should handle duplicate gracefully
# Read model should not have duplicates
curl http://localhost:3005/orders | jq ".[] | select(.orderId == \"$ORDER_ID\")"
# Should show only one order
```

**Expected Result**:
- Duplicate events handled idempotently
- Read model remains consistent
- No duplicate records

---

## ✅ Test Scenario 4: Lost Message Handling (DLQ)

### Backend Testing

**Step 1**: Create order that fails processing
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

curl -X POST http://localhost:8081/orders \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1,\"fail\":true}"
```

**Step 2**: Verify event in DLQ
```bash
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_queues name messages
# Should show message in DLQ after retries
```

**Step 3**: Process DLQ manually
```bash
# Manually process DLQ message
# Fix issue and reprocess
```

**Expected Result**:
- Failed events moved to DLQ
- No data loss
- Can reprocess later

---

## ✅ Test Scenario 5: Stale Read Handling

### Frontend Testing

**Step 1**: Open frontend
```bash
npm run dev:frontend
# Open http://localhost:3000
```

**Step 2**: Create order
- Click "Buy"
- Order created (write model)

**Step 3**: Query order list immediately
- May not show new order (stale read)
- Read model not updated yet

**Step 4**: Refresh after delay
- Wait 2 seconds
- Refresh page
- Order appears (read model updated)

**Expected Result**:
- Stale reads possible
- UI shows "Processing..." state
- Auto-refresh updates display

---

## ✅ Test Scenario 6: Consistency Across Services

### Backend Testing

**Step 1**: Create order (order service)
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
```

**Step 2**: Verify consistency
```bash
# Order service: Strong consistency
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT * FROM orders ORDER BY created_at DESC LIMIT 1;
# Should show order immediately

# Query service: Eventual consistency
curl http://localhost:3005/orders | jq '.[0]'
# May not show immediately (eventual)
```

**Expected Result**:
- Write service: Strong consistency
- Read service: Eventual consistency
- Different models, different guarantees

---

## 🎯 Frontend Testing Scenarios

### Scenario A: Stale Read UI

**Steps**:
1. Create order
2. Query order list immediately
3. Show "Processing..." state
4. Auto-refresh after delay
5. Update UI when ready

**Expected**: Clear feedback, eventual consistency handled

---

### Scenario B: Consistency Indicators

**Steps**:
1. Show data freshness timestamp
2. Indicate "Live" vs "Cached" data
3. Allow manual refresh
4. Show sync status

**Expected**: Users understand consistency model

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Duplicate events | Same event twice | Idempotent handling |
| Lost messages | Message lost | DLQ, reprocess |
| Stale reads | Read before update | Show stale data, refresh |
| Out-of-order events | Events arrive out of order | Ordering handled |
| Partial failures | Some events fail | DLQ, eventual consistency |

---

## 📊 Verification Checklist

- [ ] Strong consistency for writes (transactions)
- [ ] Eventual consistency for reads (projections)
- [ ] Duplicate events handled idempotently
- [ ] Lost messages go to DLQ
- [ ] Stale reads handled gracefully
- [ ] Consistency across services works

---

## 🐛 Debugging Tips

### Check Write Model (Strong Consistency)
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT * FROM orders ORDER BY created_at DESC LIMIT 10;
# Should show immediate updates
```

### Check Read Model (Eventual Consistency)
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT * FROM order_read_model ORDER BY created_at DESC LIMIT 10;
# May lag behind write model
```

### Check Event Lag
```bash
# Compare event store vs read model
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT COUNT(*) FROM event_store;
> SELECT COUNT(*) FROM order_read_model;
# Read model may have fewer (lag)
```

---

## 📊 Metrics to Track (Interview Gold)

- **`event_lag_seconds`**: Time from event creation to read model update
- **`read_write_divergence`**: Difference between write and read models
- **`reprocessing_count`**: Events reprocessed from DLQ
- **`consistency_violations`**: Detected inconsistencies

---

## 📝 Code References

- **Strong consistency**: `services/order-service/src/server.ts` (transactions)
- **Eventual consistency**: `workers/projection-worker/src/index.ts` (projections)
- **Event store**: `libs/eventSourcing/eventStore.ts`

---

## 💡 Consistency Model Summary

### Strong Consistency (Writes)
```typescript
// Order creation - ACID transaction
BEGIN;
INSERT INTO orders;
INSERT INTO outbox;
COMMIT;
// Both succeed or both fail
```

### Eventual Consistency (Reads)
```typescript
// Read model update - asynchronous
onOrderCreated(event) {
  updateReadModel(event); // Eventually consistent
}
// May lag behind write model
```

---

**All testing guides complete!**

