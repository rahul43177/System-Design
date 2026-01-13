# System Design Concept — Idempotency

## How to Test Idempotency

This guide shows **exactly how to test** idempotency implementation with step-by-step scenarios, edge cases, and frontend testing.

---

## 🧪 Testing Overview

**What we're testing**: Redis-backed idempotency middleware that stores responses and prevents duplicate operations using `Idempotency-Key` header.

**Code Locations**:
- Middleware: `libs/idempotency/middleware.ts`
- Protected endpoint: `services/order-service/src/server.ts` (`POST /checkout`)
- Frontend: `apps/frontend/src/App.tsx` (generates and reuses keys)

---

## ✅ Test Scenario 1: Duplicate Request (Same Key)

### Backend Testing

**Step 1**: Start services
```bash
docker compose up -d postgres redis rabbitmq
npm run dev:order
```

**Step 2**: First request with idempotency key
```bash
KEY=$(uuidgen)
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)

curl -X POST http://localhost:8081/checkout \
  -H "Idempotency-Key: $KEY" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"test-product","quantity":1}'
# Response: {"orderId":"..."}
```

**Step 3**: Duplicate request with SAME key
```bash
curl -X POST http://localhost:8081/checkout \
  -H "Idempotency-Key: $KEY" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"test-product","quantity":1}'
# Response: SAME orderId (from cache, not new order)
```

**Step 4**: Verify in Redis
```bash
docker exec -it interviewconcepts-redis-1 redis-cli
> GET idem:$KEY
# Should show stored response with same orderId
```

**Expected Result**:
- First request: Creates order, stores response
- Second request: Returns cached response (same orderId)
- No duplicate order created

---

## ✅ Test Scenario 2: Frontend Double-Click

### Frontend Testing

**Step 1**: Open frontend
```bash
npm run dev:frontend
# Open http://localhost:3000
```

**Step 2**: Enable timeout simulation
- Check "Simulate one network timeout on next checkout"
- This simulates network failure

**Step 3**: Click "Buy" button rapidly (double-click)
- First click: Request sent
- Network timeout: Request fails
- Auto-retry: Second request sent with **same** idempotency key

**Step 4**: Verify in browser console
```javascript
// Check localStorage
localStorage.getItem('checkout:idempotencyKey')
// Should show same key used for retry
```

**Step 5**: Check Network tab
- Should see 2 requests (initial + retry)
- Both have same `Idempotency-Key` header
- Second request returns cached response

**Expected Result**:
- Only one order created despite double-click
- Frontend reuses idempotency key from localStorage
- Retry returns same response

---

## ✅ Test Scenario 3: Concurrent Requests (Same Key)

### Backend Testing

**Step 1**: Send 5 concurrent requests with same key
```bash
KEY=$(uuidgen)
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)

for i in {1..5}; do
  curl -X POST http://localhost:8081/checkout \
    -H "Idempotency-Key: $KEY" \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d '{"productId":"test-product","quantity":1}' &
done
wait
```

**Step 2**: Check database
```bash
# Connect to database
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT COUNT(*) FROM orders WHERE id IN (
    SELECT id FROM orders ORDER BY created_at DESC LIMIT 5
  );
# Should be 1 (not 5)
```

**Expected Result**:
- Only 1 order created
- First request becomes "leader"
- Other 4 requests wait and return cached response
- All return same orderId

---

## ✅ Test Scenario 4: Different Keys (Different Operations)

### Backend Testing

**Step 1**: Request with key A
```bash
KEY_A=$(uuidgen)
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)

curl -X POST http://localhost:8081/checkout \
  -H "Idempotency-Key: $KEY_A" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"product-1","quantity":1}'
# Response: orderId-1
```

**Step 2**: Request with key B (different operation)
```bash
KEY_B=$(uuidgen)

curl -X POST http://localhost:8081/checkout \
  -H "Idempotency-Key: $KEY_B" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"product-2","quantity":2}'
# Response: orderId-2 (different order)
```

**Expected Result**:
- Two different orders created
- Each key treated independently
- No interference between keys

---

## ✅ Test Scenario 5: Error Response Caching

### Backend Testing

**Step 1**: Request that fails (e.g., invalid product)
```bash
KEY=$(uuidgen)
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)

curl -X POST http://localhost:8081/checkout \
  -H "Idempotency-Key: $KEY" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"non-existent","quantity":1}'
# Response: 400 or 404 error
```

**Step 2**: Retry same request
```bash
curl -X POST http://localhost:8081/checkout \
  -H "Idempotency-Key: $KEY" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"non-existent","quantity":1}'
# Response: SAME error (cached)
```

**Expected Result**:
- Error responses also cached
- Retry returns same error (not retried)
- Prevents duplicate error processing

---

## ✅ Test Scenario 6: TTL Expiration

### Backend Testing

**Step 1**: Request with key
```bash
KEY=$(uuidgen)
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)

curl -X POST http://localhost:8081/checkout \
  -H "Idempotency-Key: $KEY" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"test-product","quantity":1}'
```

**Step 2**: Check TTL in Redis
```bash
docker exec -it interviewconcepts-redis-1 redis-cli
> TTL idem:$KEY
# Should show ~86400 seconds (24 hours default)
```

**Step 3**: Wait for expiration (or manually expire)
```bash
docker exec -it interviewconcepts-redis-1 redis-cli
> DEL idem:$KEY
```

**Step 4**: Retry with same key
```bash
curl -X POST http://localhost:8081/checkout \
  -H "Idempotency-Key: $KEY" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"test-product","quantity":1}'
# Response: NEW order (cache expired)
```

**Expected Result**:
- After TTL expiration, new operation allowed
- Same key creates new order
- TTL prevents indefinite caching

---

## ✅ Test Scenario 7: Missing Idempotency Key

### Backend Testing

**Step 1**: Request WITHOUT idempotency key
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"test-product","quantity":1}'
# Request processed normally (no idempotency protection)
```

**Step 2**: Duplicate request
```bash
curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"test-product","quantity":1}'
# Creates NEW order (no protection)
```

**Expected Result**:
- Without key: No idempotency protection
- Each request creates new order
- Key is optional (backward compatible)

---

## 🎯 Frontend Testing Scenarios

### Scenario A: Double-Click Protection

**Steps**:
1. Open `http://localhost:3000`
2. Click "Buy" button twice rapidly
3. Check Network tab
4. Verify only one order created

**Expected**: Only one order despite double-click

---

### Scenario B: Network Retry with Same Key

**Steps**:
1. Enable "Simulate one network timeout"
2. Click "Buy"
3. Observe retry in Network tab
4. Verify same `Idempotency-Key` used

**Expected**: Retry uses same key, returns cached response

---

### Scenario C: Key Persistence Across Refresh

**Steps**:
1. Click "Buy" (key generated)
2. Refresh page
3. Click "Buy" again
4. Verify new key generated (old cleared on success)

**Expected**: New key for new checkout, old key cleared

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Duplicate request | Same key, same payload | Returns cached response |
| Concurrent requests | 5 requests with same key | One leader, others wait and reuse |
| Different payloads | Same key, different body | Returns cached response (key-based, not payload-based) |
| Error response | Request fails | Error cached, retry returns same error |
| Missing key | No Idempotency-Key header | Request processed normally |
| Redis down | Stop Redis | System degrades (no idempotency protection) |
| TTL expiration | Wait for TTL | New operation allowed after expiration |
| Key collision | Two different operations use same key | Second returns cached response from first |

---

## 📊 Verification Checklist

- [ ] Duplicate request returns cached response
- [ ] Frontend double-click creates only one order
- [ ] Concurrent requests handled correctly (one leader)
- [ ] Different keys create different orders
- [ ] Error responses cached
- [ ] Missing key allows normal processing
- [ ] TTL expiration works correctly
- [ ] Key persistence in localStorage works

---

## 🐛 Debugging Tips

### Check Redis Storage
```bash
docker exec -it interviewconcepts-redis-1 redis-cli
> KEYS idem:*
> GET idem:<your-key>
> TTL idem:<your-key>
```

### Monitor Logs
```bash
npm run dev:order
# Look for idempotency middleware logs
```

### Frontend DevTools
- Network tab: Check `Idempotency-Key` header
- Application tab: Check localStorage for `checkout:idempotencyKey`
- Console: Check for errors

---

## 📝 Code References

- **Idempotency middleware**: `libs/idempotency/middleware.ts`
- **Protected endpoint**: `services/order-service/src/server.ts` (line 22)
- **Frontend key management**: `apps/frontend/src/App.tsx` (lines 40-50, 87-128)

---

**Next**: Test Distributed Locks (file 15)
