# System Design Concept — CQRS (Command Query Responsibility Segregation)

## How to Test CQRS

This guide shows **exactly how to test** CQRS implementation with step-by-step scenarios, edge cases, and read model verification.

---

## 🧪 Testing Overview

**What we're testing**: Separation of write (command) and read (query) models - orders written to `orders` table, read model (`order_read_model`) updated asynchronously via projections.

**Code Locations**:
- Write model: `services/order-service/src/server.ts` (checkout endpoint)
- Read model: `services/order-query-service/src/server.ts` (`GET /orders`)
- Projection: `libs/cqrs/applyProjection.ts`
- Worker: `workers/projection-worker/src/index.ts`

---

## ✅ Test Scenario 1: Write Then Read (Eventual Consistency)

### Backend Testing

**Step 1**: Start services
```bash
docker compose up -d postgres redis rabbitmq
npm run dev:order
npm run dev:order-query
npm run dev:projection-worker
```

**Step 2**: Create order (write model)
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
# Response: {"orderId":"..."}
ORDER_ID=$(curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}" | jq -r .orderId)
```

**Step 3**: Immediately query read model (may not be ready)
```bash
curl http://localhost:3005/orders
# May not show new order yet (eventual consistency)
```

**Step 4**: Wait for projection worker (processes events)
```bash
sleep 2
```

**Step 5**: Query read model again
```bash
curl http://localhost:3005/orders | jq '.[0]'
# Should now show the new order
```

**Expected Result**:
- Order written to `orders` table immediately
- Read model updated asynchronously
- Eventual consistency (delay expected)

---

## ✅ Test Scenario 2: Read Model Projection Updates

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

**Step 2**: Check write model
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT id, status FROM orders ORDER BY created_at DESC LIMIT 1;
# Should show order in write model
```

**Step 3**: Check read model (before projection)
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT order_id, status FROM order_read_model WHERE order_id = '$ORDER_ID';
# May be empty (not yet projected)
```

**Step 4**: Wait for projection
```bash
sleep 2
```

**Step 5**: Verify read model updated
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT order_id, status, product_id, quantity FROM order_read_model ORDER BY created_at DESC LIMIT 1;
# Should show order in read model
```

**Expected Result**:
- Write model updated immediately
- Read model updated asynchronously
- Projection worker processes events

---

## ✅ Test Scenario 3: Status Updates (Confirmed Order)

### Backend Testing

**Step 1**: Create order (status: CREATED)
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

**Step 2**: Wait for saga to complete (status: CONFIRMED)
```bash
sleep 3
```

**Step 3**: Check read model status
```bash
curl http://localhost:3005/orders | jq ".[] | select(.orderId == \"$ORDER_ID\")"
# Should show: status='CONFIRMED', reservationId and paymentId populated
```

**Expected Result**:
- Initial projection: status='CREATED'
- After saga: status='CONFIRMED'
- Read model reflects latest state

---

## ✅ Test Scenario 4: Multiple Events (Order Lifecycle)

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

**Step 2**: Check event store
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT event_type, created_at FROM event_store WHERE aggregate_id = '$ORDER_ID' ORDER BY version;
# Should show: order.created, order.confirmed (or order.failed)
```

**Step 3**: Verify read model reflects all events
```bash
sleep 3
curl http://localhost:3005/orders | jq ".[] | select(.orderId == \"$ORDER_ID\")"
# Should show final state (CONFIRMED or FAILED)
```

**Expected Result**:
- Multiple events processed
- Read model reflects final state
- Projection handles all event types

---

## ✅ Test Scenario 5: Projection Worker Failure (Retry)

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

**Step 2**: Stop projection worker
```bash
# Kill projection worker process
```

**Step 3**: Verify read model not updated
```bash
curl http://localhost:3005/orders | jq ".[] | select(.orderId == \"$ORDER_ID\")"
# May not show order (worker stopped)
```

**Step 4**: Restart worker
```bash
npm run dev:projection-worker
```

**Step 5**: Verify read model updated
```bash
sleep 2
curl http://localhost:3005/orders | jq ".[] | select(.orderId == \"$ORDER_ID\")"
# Should now show order
```

**Expected Result**:
- Events remain in queue during worker failure
- Worker processes events on restart
- Read model eventually consistent

---

## 🎯 Frontend Testing Scenarios

### Scenario A: Order List Updates

**Steps**:
1. Open `http://localhost:3000`
2. Create order via "Buy" button
3. Query order list API (`GET /orders`)
4. Verify order appears (may need to wait)

**Expected**: Order appears in list after projection

---

### Scenario B: Order Status Changes

**Steps**:
1. Create order
2. Wait for saga to complete
3. Query order list
4. Verify status updated (CREATED → CONFIRMED)

**Expected**: Status reflects latest state

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Immediate read | Query right after write | May not see order (eventual consistency) |
| Projection failure | Stop worker | Events queued, processed on restart |
| Multiple events | Order lifecycle | Read model reflects final state |
| Duplicate events | Same event processed twice | Idempotent projection (no duplicates) |
| Out-of-order events | Events arrive out of order | Projection handles ordering |
| Read model lag | High write volume | Read model catches up eventually |

---

## 📊 Verification Checklist

- [ ] Write model updated immediately
- [ ] Read model updated asynchronously
- [ ] Projection worker processes events
- [ ] Status updates reflected in read model
- [ ] Multiple events handled correctly
- [ ] Worker failure doesn't lose events
- [ ] Read model eventually consistent

---

## 🐛 Debugging Tips

### Check Write Model
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT * FROM orders ORDER BY created_at DESC LIMIT 10;
```

### Check Read Model
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT * FROM order_read_model ORDER BY created_at DESC LIMIT 10;
```

### Check Event Store
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT * FROM event_store WHERE aggregate_type='order' ORDER BY created_at DESC LIMIT 10;
```

### Monitor Projection Worker
```bash
npm run dev:projection-worker
# Look for: "consuming" and projection logs
```

---

## 📝 Code References

- **Write model**: `services/order-service/src/server.ts`
- **Read model**: `services/order-query-service/src/server.ts`
- **Projection**: `libs/cqrs/applyProjection.ts`
- **Worker**: `workers/projection-worker/src/index.ts`

---

**Next**: Test Event Sourcing (file 19)
