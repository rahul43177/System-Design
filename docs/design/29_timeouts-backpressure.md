# System Design Concept — Timeouts & Backpressure

## How to Test Timeouts & Backpressure

This guide shows **exactly how to test** timeout handling and backpressure mechanisms to prevent cascading failures and resource exhaustion.

---

## 🧪 Testing Overview

**What we're testing**: Timeout handling at HTTP, database, and queue levels, plus backpressure mechanisms to prevent overload.

**Code Locations**:
- HTTP timeouts: `apps/frontend/src/App.tsx` (`fetchWithTimeout`)
- Queue backpressure: `workers/projection-worker/src/index.ts` (`prefetch`)
- Database timeouts: `libs/db/postgres.ts`

---

## ✅ Test Scenario 1: HTTP Request Timeout

### Backend Testing

**Step 1**: Start services
```bash
docker compose up -d postgres redis rabbitmq
npm run dev:order
```

**Step 2**: Simulate slow service
```typescript
// In order service, add delay
app.post('/checkout', async (req, res) => {
  await sleep(10000); // 10 second delay
  // ... normal logic
});
```

**Step 3**: Test timeout (5 second timeout)
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

timeout 6 curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
# Should timeout after 5 seconds
```

**Expected Result**:
- Request times out after configured limit
- Returns 504 Gateway Timeout
- Prevents hanging requests

---

## ✅ Test Scenario 2: Frontend Timeout Handling

### Frontend Testing

**Step 1**: Open frontend
```bash
npm run dev:frontend
# Open http://localhost:3000
```

**Step 2**: Enable timeout simulation
- Check "Simulate one network timeout"
- Click "Buy"

**Step 3**: Verify timeout handling
- Request times out (1ms for simulation)
- Auto-retry with same idempotency key
- Second request succeeds

**Step 4**: Check Network tab
- First request: Timeout
- Second request: Success
- Same `Idempotency-Key` used

**Expected Result**:
- Frontend handles timeout gracefully
- Auto-retry with same key
- User sees loading state

---

## ✅ Test Scenario 3: Database Query Timeout

### Backend Testing

**Step 1**: Set database timeout
```sql
-- In PostgreSQL connection
SET statement_timeout = '3s';
```

**Step 2**: Execute slow query
```sql
-- Simulate slow query
SELECT pg_sleep(5);
-- Should timeout after 3 seconds
```

**Step 3**: Verify timeout error
```bash
# Query should fail with timeout error
# Error: canceling statement due to statement_timeout
```

**Expected Result**:
- Database queries timeout
- Prevents long-running queries
- Connection pool not exhausted

---

## ✅ Test Scenario 4: Queue Backpressure (Prefetch)

### Backend Testing

**Step 1**: Start projection worker
```bash
npm run dev:projection-worker
# Prefetch: 5 messages
```

**Step 2**: Create many orders
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

for i in {1..20}; do
  curl -X POST http://localhost:8081/orders \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}" &
done
wait
```

**Step 3**: Verify prefetch limit
```bash
# Worker processes 5 messages at a time
# Queue depth: 20 messages
# Worker prefetch: 5
# Remaining: 15 in queue (backpressure)
```

**Expected Result**:
- Prefetch limits concurrent processing
- Queue depth controlled
- Prevents worker overload

---

## ✅ Test Scenario 5: Queue Depth Monitoring

### Backend Testing

**Step 1**: Check queue depth
```bash
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_queues name messages
# Should show message count per queue
```

**Step 2**: High queue depth (backpressure)
```bash
# Create 100 orders
for i in {1..100}; do
  curl -X POST http://localhost:8081/orders \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}" &
done
wait
```

**Step 3**: Monitor queue depth
```bash
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_queues name messages
# Should show high message count
# Alert if depth > threshold
```

**Expected Result**:
- Queue depth monitored
- Alerts on high depth
- Backpressure prevents overload

---

## ✅ Test Scenario 6: Connection Pool Exhaustion Prevention

### Backend Testing

**Step 1**: Set connection pool limit
```typescript
// In libs/db/postgres.ts
const pool = new Pool({
  max: 10, // Max 10 connections
  idleTimeoutMillis: 30000
});
```

**Step 2**: Exhaust pool with slow queries
```bash
# Create 20 concurrent slow queries
for i in {1..20}; do
  curl http://localhost:8081/products &
done
wait
```

**Step 3**: Verify pool exhaustion handling
```bash
# First 10: Succeed (pool available)
# Next 10: Wait or fail gracefully
# Check logs for pool exhaustion warnings
```

**Expected Result**:
- Pool limit enforced
- Excess requests queued or rejected
- No thread exhaustion

---

## ✅ Test Scenario 7: Cascading Failure Prevention

### Backend Testing

**Step 1**: Slow downstream service
```bash
# Payment service responds slowly (5 seconds)
```

**Step 2**: Multiple requests
```bash
for i in {1..10}; do
  curl -X POST http://localhost:8081/checkout \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}" &
done
wait
```

**Step 3**: Verify timeout prevents cascade
```bash
# Requests timeout after 2 seconds
# Don't wait for slow payment service
# Circuit breaker opens after failures
```

**Expected Result**:
- Timeouts prevent cascading failures
- Circuit breaker opens
- System degrades gracefully

---

## 🎯 Frontend Testing Scenarios

### Scenario A: Request Timeout UI

**Steps**:
1. Simulate timeout
2. Show loading indicator
3. Timeout occurs
4. Show error message
5. Enable retry button

**Expected**: Clear timeout feedback, retry option

---

### Scenario B: Backpressure Handling

**Steps**:
1. Queue depth high
2. Disable submit button
3. Show "System busy" message
4. Re-enable when queue clears

**Expected**: Prevents overwhelming system

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Slow dependency | 10s response | Timeout after limit |
| Queue overload | 1000 messages | Prefetch limits processing |
| Connection exhaustion | 20 concurrent | Pool limit enforced |
| Cascading failures | Slow downstream | Timeout + circuit breaker |
| Partial timeout | Some requests timeout | Others continue working |

---

## 📊 Verification Checklist

- [ ] HTTP timeouts work (504 after limit)
- [ ] Frontend handles timeouts gracefully
- [ ] Database query timeouts work
- [ ] Queue backpressure (prefetch) limits load
- [ ] Queue depth monitored
- [ ] Connection pool limits enforced
- [ ] Cascading failures prevented

---

## 🐛 Debugging Tips

### Check Timeout Configuration
```bash
# HTTP timeout in frontend
# Check: apps/frontend/src/App.tsx (fetchWithTimeout)

# Database timeout
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SHOW statement_timeout;
```

### Monitor Queue Depth
```bash
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_queues name messages
# Alert if depth > 1000
```

### Check Connection Pool
```bash
# Check active connections
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT count(*) FROM pg_stat_activity;
```

---

## 📊 Metrics to Track (Interview Gold)

- **`request_timeout_total`**: Total timeout errors
- **`queue_depth`**: Current queue depth
- **`connection_pool_usage`**: Active/total connections
- **`p95_latency`**: 95th percentile latency
- **`p99_latency`**: 99th percentile latency

---

## 📝 Code References

- **HTTP timeout**: `apps/frontend/src/App.tsx` (lines 72-80)
- **Queue prefetch**: `workers/projection-worker/src/index.ts` (line 56)
- **Database timeout**: `libs/db/postgres.ts`

---

## 💡 Implementation Example

```typescript
// HTTP Timeout
async function fetchWithTimeout(url: string, options: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Queue Backpressure
channel.prefetch(10); // Process max 10 messages concurrently

// Database Timeout
const pool = new Pool({
  statement_timeout: 3000, // 3 seconds
  query_timeout: 3000
});
```

---

**Next**: Test Configuration Management (file 30)

