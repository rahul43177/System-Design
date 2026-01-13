# System Design Concept — Outbox Pattern

## How to Test Outbox Pattern

This guide shows **exactly how to test** the Outbox pattern implementation with step-by-step scenarios, edge cases, and verification steps.

---

## 🧪 Testing Overview

**What we're testing**: Atomic event publishing using Outbox pattern - events written to database in same transaction as business data, then published by worker.

**Code Locations**:
- Outbox insertion: `libs/outbox/outbox.ts`
- Worker: `workers/outbox-worker/src/index.ts`
- Usage: `services/order-service/src/server.ts` (checkout endpoint)

---

## ✅ Test Scenario 1: Event Published After Transaction Commit

### Backend Testing

**Step 1**: Start services
```bash
docker compose up -d postgres redis rabbitmq
npm run dev:order
npm run dev:outbox-worker
```

**Step 2**: Create order (triggers outbox event)
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"test-product","quantity":1}'
# Response: {"orderId":"..."}
```

**Step 3**: Check outbox table
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT id, event_type, routing_key, processed_at FROM outbox ORDER BY created_at DESC LIMIT 1;
# Should show: processed_at IS NULL (not yet processed)
```

**Step 4**: Wait for worker (polls every 1 second)
```bash
sleep 2
```

**Step 5**: Verify event processed
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT id, event_type, processed_at FROM outbox ORDER BY created_at DESC LIMIT 1;
# Should show: processed_at IS NOT NULL (processed)
```

**Step 6**: Check RabbitMQ queue
```bash
# Check if message published to RabbitMQ
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_queues
# Should show messages in order.created queue
```

**Expected Result**:
- Order created in database
- Event written to outbox (same transaction)
- Worker picks up event
- Event published to RabbitMQ
- Outbox marked as processed

---

## ✅ Test Scenario 2: Transaction Rollback (Event Not Published)

### Backend Testing

**Step 1**: Trigger transaction failure
```bash
# Use invalid data that causes transaction rollback
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"non-existent-product","quantity":-1}'
# Response: Error (transaction rolled back)
```

**Step 2**: Verify outbox empty
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT COUNT(*) FROM outbox WHERE processed_at IS NULL;
# Should be 0 (no event written if transaction failed)
```

**Expected Result**:
- Transaction rolled back
- No event in outbox
- No message published
- Data consistency maintained

---

## ✅ Test Scenario 3: Worker Failure (Event Retried)

### Backend Testing

**Step 1**: Create order
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"test-product","quantity":1}'
```

**Step 2**: Stop RabbitMQ (simulate worker failure)
```bash
docker stop interviewconcepts-rabbitmq-1
```

**Step 3**: Restart worker (will retry)
```bash
# Worker will try to publish, fail, increment attempts
npm run dev:outbox-worker
# Check logs: Should see publish failed warnings
```

**Step 4**: Restart RabbitMQ
```bash
docker start interviewconcepts-rabbitmq-1
```

**Step 5**: Verify event eventually processed
```bash
sleep 2
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT id, attempts, processed_at FROM outbox ORDER BY created_at DESC LIMIT 1;
# Should show: processed_at IS NOT NULL, attempts > 0
```

**Expected Result**:
- Event remains in outbox during failure
- Worker retries on next poll
- Event eventually published
- Attempts counter incremented

---

## ✅ Test Scenario 4: Multiple Events (Batch Processing)

### Backend Testing

**Step 1**: Create multiple orders
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)

for i in {1..5}; do
  curl -X POST http://localhost:8081/checkout \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d "{\"productId\":\"product-$i\",\"quantity\":1}" &
done
wait
```

**Step 2**: Check outbox (should have 5 events)
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT COUNT(*) FROM outbox WHERE processed_at IS NULL;
# Should show 5 (or less if worker already processed some)
```

**Step 3**: Verify batch processing
```bash
# Worker processes batches of 50
# Check logs for batch processing
npm run dev:outbox-worker
# Should see: "published X events"
```

**Expected Result**:
- Multiple events in outbox
- Worker processes in batches
- All events eventually published
- Efficient batch processing

---

## ✅ Test Scenario 5: Concurrent Workers (No Duplicate Publishing)

### Backend Testing

**Step 1**: Create order
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"test-product","quantity":1}'
```

**Step 2**: Start multiple workers (simulate scaling)
```bash
# Terminal 1
npm run dev:outbox-worker

# Terminal 2 (simulate second worker)
npm run dev:outbox-worker
```

**Step 3**: Verify only one processes event
```bash
# Check processed_at
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT COUNT(*) FROM outbox WHERE processed_at IS NOT NULL;
# Should be 1 (not 2)
```

**Expected Result**:
- `FOR UPDATE SKIP LOCKED` prevents duplicate processing
- Only one worker processes each event
- No duplicate messages published

---

## ✅ Test Scenario 6: Event Ordering (FIFO)

### Backend Testing

**Step 1**: Create orders sequentially
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"product-1","quantity":1}'

sleep 1

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"product-2","quantity":1}'
```

**Step 2**: Verify ordering in outbox
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT id, event_type, created_at FROM outbox ORDER BY created_at ASC;
# Should show: order-1 before order-2
```

**Step 3**: Verify worker processes in order
```bash
# Worker uses: ORDER BY created_at ASC
# Check logs: Should process order-1 before order-2
```

**Expected Result**:
- Events stored in creation order
- Worker processes FIFO (oldest first)
- Ordering maintained

---

## 🎯 Frontend Testing Scenarios

### Scenario A: Order Creation Triggers Event

**Steps**:
1. Open `http://localhost:3000`
2. Click "Buy" on a product
3. Check backend logs for outbox event
4. Verify event in database

**Expected**: Order created, event in outbox

---

### Scenario B: Async Order Creation

**Steps**:
1. Open `http://localhost:3000`
2. Click "Create async order"
3. Check outbox table
4. Wait for worker to process
5. Verify message in RabbitMQ

**Expected**: Event published asynchronously

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Transaction rollback | Invalid data | No event in outbox |
| Worker down | Stop worker | Events accumulate, processed when worker restarts |
| RabbitMQ down | Stop RabbitMQ | Worker retries, events remain unprocessed |
| Concurrent workers | Multiple workers | Only one processes each event (SKIP LOCKED) |
| Batch processing | Multiple events | Worker processes in batches |
| Event ordering | Sequential orders | FIFO ordering maintained |
| Duplicate processing | Same event | SKIP LOCKED prevents duplicates |

---

## 📊 Verification Checklist

- [ ] Event written to outbox in same transaction
- [ ] Worker picks up unprocessed events
- [ ] Event published to RabbitMQ
- [ ] Outbox marked as processed
- [ ] Transaction rollback prevents event publishing
- [ ] Worker retries on failure
- [ ] Concurrent workers don't duplicate
- [ ] Events processed in order (FIFO)

---

## 🐛 Debugging Tips

### Check Outbox Table
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT * FROM outbox ORDER BY created_at DESC LIMIT 10;
> SELECT COUNT(*) FROM outbox WHERE processed_at IS NULL;
```

### Monitor Worker Logs
```bash
npm run dev:outbox-worker
# Look for: "published X events" or "publish failed"
```

### Check RabbitMQ
```bash
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_queues
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_exchanges
```

---

## 📝 Code References

- **Outbox insertion**: `libs/outbox/outbox.ts`
- **Worker**: `workers/outbox-worker/src/index.ts`
- **Usage**: `services/order-service/src/server.ts` (checkout endpoint)

---

**Next**: Test Saga Pattern (file 17)
