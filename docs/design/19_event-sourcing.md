# System Design Concept — Event Sourcing

## How to Test Event Sourcing

This guide shows **exactly how to test** event sourcing - storing state changes as events and replaying them.

---

## 🧪 Testing Overview

**What we're testing**: Event store that captures all state changes, optimistic locking, and event replay.

**Code Locations**:
- Event store: `libs/eventSourcing/eventStore.ts`
- Aggregate: `libs/eventSourcing/orderAggregate.ts`
- Replay: `workers/replay-worker/src/index.ts`

---

## ✅ Test Scenario 1: Event Storage

### Backend Testing

**Step 1**: Start services
```bash
docker compose up -d postgres
npm run dev:order
```

**Step 2**: Create order (generates events)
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

**Step 3**: Verify events stored
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT event_type, version, created_at FROM event_store 
  WHERE aggregate_id = '$ORDER_ID' ORDER BY version;
# Should show: order.created (v1), order.confirmed (v2) or order.failed (v2)
```

**Expected**: All state changes stored as events

---

## ✅ Test Scenario 2: Optimistic Locking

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

**Step 2**: Verify version tracking
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT aggregate_id, MAX(version) as max_version FROM event_store 
  WHERE aggregate_type='order' GROUP BY aggregate_id;
# Should show version increments
```

**Expected**: Version prevents concurrent modifications

---

## ✅ Test Scenario 3: Event Replay

### Backend Testing

**Step 1**: Create orders
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

for i in {1..3}; do
  curl -X POST http://localhost:8081/checkout \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
done
```

**Step 2**: Run replay worker
```bash
npm run replay:orders
# Replays all events, rebuilds read model
```

**Step 3**: Verify read model rebuilt
```bash
curl http://localhost:3005/orders | jq 'length'
# Should show all orders
```

**Expected**: Events replayed, read model rebuilt

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Concurrent events | Same aggregate | Optimistic locking prevents conflicts |
| Event replay | Replay worker | Read model rebuilt from events |
| Missing events | Query event store | All events present |

---

## 📊 Verification Checklist

- [ ] Events stored for all changes
- [ ] Optimistic locking works
- [ ] Event replay rebuilds state
- [ ] Version tracking correct

---

## 📝 Code References

- **Event store**: `libs/eventSourcing/eventStore.ts`
- **Replay**: `workers/replay-worker/src/index.ts`

---

**Next**: Test Microservices Architecture (file 20)
