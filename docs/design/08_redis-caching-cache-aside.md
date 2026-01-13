# System Design Concept — Redis Caching (Cache-Aside Pattern)

## How to Test Redis Caching

This guide shows **exactly how to test** Redis caching implementation with step-by-step scenarios, edge cases, and frontend testing.

---

## 🧪 Testing Overview

**What we're testing**: Multi-level caching (L1: Frontend memory, L2: Redis) with cache-aside pattern, TTL expiration, and graceful degradation.

**Code Locations**:
- Backend: `libs/redis/cache.ts` (`cacheAside`, `invalidate`)
- Frontend: `apps/frontend/src/App.tsx` (`fetchProductsL1`)
- Service: `services/product-service/src/server.ts`

---

## ✅ Test Scenario 1: Cache Hit (Happy Path)

### Backend Testing

**Step 1**: Start infrastructure
```bash
docker compose up -d postgres redis
npm run dev:product
```

**Step 2**: First request (cache miss)
```bash
# Clear Redis first
docker exec -it interviewconcepts-redis-1 redis-cli FLUSHALL

# First request - should hit database
curl http://localhost:8081/products
# Check logs: Should see database query
```

**Step 3**: Second request (cache hit)
```bash
# Second request - should hit Redis
curl http://localhost:8081/products
# Check logs: Should NOT see database query (faster response)
```

**Expected Result**:
- First request: ~50-100ms (database query)
- Second request: ~5-10ms (Redis cache)
- Response data identical

**Verify in Redis**:
```bash
docker exec -it interviewconcepts-redis-1 redis-cli
> KEYS products:*
> GET products:all
# Should see JSON data with TTL
> TTL products:all
# Should show remaining seconds (60s default)
```

---

## ✅ Test Scenario 2: Cache Invalidation on Write

### Backend Testing

**Step 1**: Read products (populate cache)
```bash
curl http://localhost:8081/products
# Cache now populated
```

**Step 2**: Create new product (should invalidate cache)
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
curl -X POST http://localhost:8081/products \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"New Product","priceCents":9999}'
```

**Step 3**: Verify cache was invalidated
```bash
docker exec -it interviewconcepts-redis-1 redis-cli
> GET products:all
# Should return (nil) - cache cleared
```

**Step 4**: Next read should repopulate cache
```bash
curl http://localhost:8081/products
# Should include new product, cache repopulated
```

**Expected Result**:
- Cache cleared after write
- Next read fetches fresh data from DB
- Cache repopulated with new data

---

## ✅ Test Scenario 3: Redis Down (Graceful Degradation)

### Backend Testing

**Step 1**: Stop Redis
```bash
docker stop interviewconcepts-redis-1
```

**Step 2**: Request should still work (fallback to DB)
```bash
curl http://localhost:8081/products
# Should still return products (from database)
# Check logs: Should see warning about Redis failure
```

**Step 3**: Write should still work
```bash
curl -X POST http://localhost:8081/products \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Product Without Cache","priceCents":5000}'
# Should succeed (invalidation fails gracefully)
```

**Expected Result**:
- System continues working without Redis
- Logs show Redis warnings but no errors
- Performance degrades but functionality intact

---

## ✅ Test Scenario 4: Frontend L1 Cache (Memory Cache)

### Frontend Testing

**Step 1**: Open browser DevTools (Network tab)
```bash
# Start frontend
npm run dev:frontend
# Open http://localhost:3000
```

**Step 2**: First page load
- Open Network tab
- Refresh page
- Should see: `GET /products` request
- Check: Response time ~50-100ms

**Step 3**: Re-render without refresh
- React re-renders (e.g., toggle checkbox)
- Check Network tab: **NO new request**
- Products still displayed (from memory cache)

**Step 4**: Verify memory cache
```javascript
// In browser console
// Check that productsMemoryCache exists
console.log('Memory cache prevents duplicate requests');
```

**Expected Result**:
- First load: 1 network request
- Subsequent renders: 0 network requests (memory cache)
- Page refresh clears memory cache

---

## ✅ Test Scenario 5: TTL Expiration

### Backend Testing

**Step 1**: Set short TTL for testing
```typescript
// In services/product-service/src/server.ts
// Change TTL from 60 to 5 seconds for testing
const products = await cacheAside<Product[]>('products:all', 5, loadAllProductsFromDb);
```

**Step 2**: Populate cache
```bash
curl http://localhost:8081/products
```

**Step 3**: Verify cache exists
```bash
docker exec -it interviewconcepts-redis-1 redis-cli
> TTL products:all
# Should show ~5 seconds
```

**Step 4**: Wait for expiration
```bash
sleep 6
```

**Step 5**: Request should hit database again
```bash
curl http://localhost:8081/products
# Check logs: Should see database query (cache expired)
```

**Expected Result**:
- Cache expires after TTL
- Next request fetches from DB
- Cache repopulated with new TTL

---

## ✅ Test Scenario 6: Concurrent Requests (Cache Stampede Prevention)

### Backend Testing

**Step 1**: Clear cache
```bash
docker exec -it interviewconcepts-redis-1 redis-cli FLUSHALL
```

**Step 2**: Send 10 concurrent requests
```bash
# Using parallel requests
for i in {1..10}; do
  curl http://localhost:8081/products &
done
wait
```

**Step 3**: Check database logs
- Should see **only 1 database query** (not 10)
- Other 9 requests wait for first to complete
- All return same data

**Expected Result**:
- Single database query despite concurrent requests
- Cache populated once
- All requests get same cached data

---

## ✅ Test Scenario 7: Corrupt Cache Data

### Backend Testing

**Step 1**: Manually set corrupt data in Redis
```bash
docker exec -it interviewconcepts-redis-1 redis-cli
> SET products:all "invalid json!!!"
> EXPIRE products:all 60
```

**Step 2**: Request should handle gracefully
```bash
curl http://localhost:8081/products
# Should return products (from database, not corrupt cache)
```

**Step 3**: Verify cache repopulated
```bash
docker exec -it interviewconcepts-redis-1 redis-cli
> GET products:all
# Should show valid JSON (repopulated)
```

**Expected Result**:
- Corrupt cache treated as cache miss
- Falls back to database
- Cache repopulated with valid data

---

## 🎯 Frontend Testing Scenarios

### Scenario A: Products Load on Page Load

**Steps**:
1. Open `http://localhost:3000`
2. Check Network tab
3. Verify `GET /products` request
4. Verify products displayed

**Expected**: Products load successfully

---

### Scenario B: Memory Cache Prevents Duplicate Requests

**Steps**:
1. Load page (products fetched)
2. Toggle "Simulate timeout" checkbox
3. Check Network tab
4. Verify **no new** `/products` request

**Expected**: No duplicate requests due to L1 cache

---

### Scenario C: Cache Invalidation After Product Creation

**Steps**:
1. Load products
2. Create product via API (outside frontend)
3. Refresh page
4. Verify new product appears

**Expected**: Fresh data after refresh (cache invalidated)

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Redis down | Stop Redis container | System works, falls back to DB |
| Corrupt cache | Set invalid JSON in Redis | Treated as cache miss, repopulated |
| Cache stampede | 10 concurrent requests | Single DB query, all get cached data |
| TTL expiration | Wait for TTL to expire | Cache expires, next request hits DB |
| Network timeout | Simulate slow Redis | Falls back to DB gracefully |
| Cache set failure | Disconnect Redis mid-write | Write continues, cache optional |
| Empty cache | Clear Redis | First request hits DB, populates cache |

---

## 📊 Performance Verification

### Measure Cache Effectiveness

```bash
# Without cache (Redis stopped)
time curl http://localhost:8081/products
# Expected: ~50-100ms

# With cache (Redis running, cache populated)
time curl http://localhost:8081/products
# Expected: ~5-10ms (10x faster)
```

### Monitor Redis Memory

```bash
docker exec -it interviewconcepts-redis-1 redis-cli
> INFO memory
> DBSIZE
# Check memory usage and key count
```

---

## 🐛 Debugging Tips

### Check Cache Status
```bash
# List all cache keys
docker exec -it interviewconcepts-redis-1 redis-cli KEYS "*"

# Check specific key
docker exec -it interviewconcepts-redis-1 redis-cli GET "products:all"

# Check TTL
docker exec -it interviewconcepts-redis-1 redis-cli TTL "products:all"
```

### Monitor Logs
```bash
# Backend logs show cache hits/misses
npm run dev:product
# Look for: [cache] get failed or cache operations
```

### Frontend DevTools
- Network tab: Shows actual HTTP requests
- Console: Check for errors
- Application tab: Check localStorage (for idempotency keys)

---

## ✅ Verification Checklist

- [ ] Cache hit works (second request faster)
- [ ] Cache invalidation works (write clears cache)
- [ ] Redis down gracefully degrades
- [ ] Frontend L1 cache prevents duplicate requests
- [ ] TTL expiration works correctly
- [ ] Concurrent requests don't cause stampede
- [ ] Corrupt cache handled gracefully
- [ ] Performance improvement measurable (10x faster)

---

## 📝 Code References

- **Cache implementation**: `libs/redis/cache.ts`
- **Usage in service**: `services/product-service/src/server.ts` (line 95)
- **Frontend cache**: `apps/frontend/src/App.tsx` (lines 11-32)

---

**Next**: Test Idempotency pattern (file 14)
