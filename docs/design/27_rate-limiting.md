# System Design Concept — Rate Limiting

## How to Test Rate Limiting

This guide shows **exactly how to test** rate limiting implementation with step-by-step scenarios, edge cases, and frontend testing.

---

## 🧪 Testing Overview

**What we're testing**: Rate limiting to prevent API abuse and protect services from overload - Redis-based sliding window or token bucket algorithm.

**Code Locations**:
- Rate limiter middleware: `libs/rateLimiting/middleware.ts` (to be created)
- NGINX config: `gateway/nginx.conf` (edge-level rate limiting)

---

## ✅ Test Scenario 1: Basic Rate Limiting (Redis-Based)

### Backend Testing

**Step 1**: Start services
```bash
docker compose up -d redis postgres
npm run dev:product
```

**Step 2**: Send requests within limit
```bash
for i in {1..10}; do
  curl http://localhost:8081/products &
done
wait
# All should return 200 OK
```

**Step 3**: Exceed rate limit
```bash
for i in {1..120}; do
  curl http://localhost:8081/products &
done
wait
# First 100: 200 OK
# After 100: 429 Too Many Requests
```

**Step 4**: Verify rate limit response
```bash
curl http://localhost:8081/products
# Response: 429
# Headers: Retry-After: 60
# Body: {"error":"rate_limit_exceeded","retryAfter":60}
```

**Expected Result**:
- Requests within limit succeed
- Excess requests return 429
- `Retry-After` header indicates when to retry

---

## ✅ Test Scenario 2: Rate Limit by User ID

### Backend Testing

**Step 1**: Authenticated requests
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"user-1"}' | jq -r .token)

for i in {1..10}; do
  curl -H "Authorization: Bearer $TOKEN" http://localhost:8081/products &
done
wait
# All succeed (user-specific limit)
```

**Step 2**: Different user (separate limit)
```bash
TOKEN2=$(curl -X POST http://localhost:8081/token -d '{"userId":"user-2"}' | jq -r .token)

for i in {1..10}; do
  curl -H "Authorization: Bearer $TOKEN2" http://localhost:8081/products &
done
wait
# Also succeeds (separate counter)
```

**Expected Result**:
- Rate limits per user (not global)
- Each user has independent limit

---

## ✅ Test Scenario 3: Rate Limit Window Reset

### Backend Testing

**Step 1**: Exceed limit
```bash
for i in {1..110}; do
  curl http://localhost:8081/products &
done
wait
# Last 10 return 429
```

**Step 2**: Wait for window reset (60 seconds)
```bash
sleep 61
```

**Step 3**: Verify limit reset
```bash
curl http://localhost:8081/products
# Should return 200 OK (limit reset)
```

**Step 4**: Check Redis key expiration
```bash
docker exec -it interviewconcepts redis-cli
> TTL rate:anonymous:products
# Should show remaining seconds or -2 (expired)
```

**Expected Result**:
- Rate limit window resets after TTL
- Redis keys expire automatically
- Requests succeed after reset

---

## ✅ Test Scenario 4: NGINX Edge-Level Rate Limiting

### Backend Testing

**Step 1**: Configure NGINX rate limiting
```nginx
# In gateway/nginx.conf
limit_req_zone $binary_remote_addr zone=api_limit:10m rate=10r/s;

server {
  location /api/ {
    limit_req zone=api_limit burst=20 nodelay;
    proxy_pass http://backend;
  }
}
```

**Step 2**: Test edge-level limiting
```bash
for i in {1..50}; do
  curl http://localhost:8081/products &
done
wait
# First 10: 200 OK
# Next 20: 200 OK (burst)
# After: 503 Service Unavailable (NGINX limit)
```

**Expected Result**:
- NGINX blocks excess at edge
- Burst allows temporary spikes
- Protects backend from overload

---

## ✅ Test Scenario 5: Frontend Rate Limit Handling

### Frontend Testing

**Step 1**: Open frontend
```bash
npm run dev:frontend
# Open http://localhost:3000
```

**Step 2**: Rapidly click "Buy" button
- Send multiple checkout requests quickly
- First requests succeed
- Later requests fail with 429

**Step 3**: Verify error handling
- UI shows toast: "Too many requests. Please try again later."
- Disable button temporarily
- Show retry countdown

**Expected Result**:
- Frontend handles 429 gracefully
- User sees clear error message
- Retry after delay

---

## ✅ Test Scenario 6: Distributed Rate Limiting

### Backend Testing

**Step 1**: Start multiple service instances
```bash
# Start 3 product service instances
docker compose up -d --scale product-service=3
```

**Step 2**: Send requests across instances
```bash
for i in {1..150}; do
  curl http://localhost:8081/products &
done
wait
```

**Step 3**: Verify shared Redis counter
```bash
docker exec -it interviewconcepts-redis-1 redis-cli
> GET rate:anonymous:products
# Should show count across all instances
```

**Expected Result**:
- Redis provides shared counter
- Rate limit enforced across instances
- No bypass via different instance

---

## ✅ Test Scenario 7: Different Limits for Different Endpoints

### Backend Testing

**Step 1**: Test read endpoint (higher limit)
```bash
for i in {1..100}; do
  curl http://localhost:8081/products &
done
wait
# All succeed (read: 100/min)
```

**Step 2**: Test write endpoint (lower limit)
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)

for i in {1..20}; do
  curl -X POST http://localhost:8081/products \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d '{"name":"Product","priceCents":1000}' &
done
wait
# First 10: 201 Created
# After: 429 (write: 10/min)
```

**Expected Result**:
- Read endpoints: Higher limits
- Write endpoints: Lower limits
- Different limits per endpoint type

---

## 🎯 Frontend Testing Scenarios

### Scenario A: Rate Limit Error Display

**Steps**:
1. Rapidly trigger multiple requests
2. Receive 429 response
3. Display error message
4. Show retry countdown

**Expected**: Clear error message, retry guidance

---

### Scenario B: Request Throttling

**Steps**:
1. Implement client-side throttling
2. Limit requests to 1 per second
3. Queue excess requests
4. Process queue gradually

**Expected**: Prevents hitting rate limit

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Distributed instances | Multiple services | Shared Redis counter |
| Logged-in vs anonymous | Different users | Separate limits |
| Retry storm | Rapid retries | Rate limit prevents abuse |
| IP blocking | Abusive IP | Temporary block |
| Burst traffic | Spike in requests | Burst allowance, then limit |
| Window reset | Wait for TTL | Limit resets |

---

## 📊 Verification Checklist

- [ ] Rate limit enforced (429 after limit)
- [ ] Per-user limits work
- [ ] Window resets after TTL
- [ ] NGINX edge limiting works
- [ ] Frontend handles 429 gracefully
- [ ] Distributed rate limiting works
- [ ] Different limits per endpoint
- [ ] `Retry-After` header present

---

## 🐛 Debugging Tips

### Check Redis Rate Limit Keys
```bash
docker exec -it interviewconcepts-redis-1 redis-cli
> KEYS rate:*
> GET rate:anonymous:products
> TTL rate:anonymous:products
```

### Monitor Rate Limit Hits
```bash
# Check service logs
npm run dev:product
# Look for: rate_limit_exceeded logs
```

### Test Rate Limit Reset
```bash
# Manually expire key
docker exec -it interviewconcepts-redis-1 redis-cli
> DEL rate:anonymous:products
# Next request should succeed
```

---

## 📊 Metrics to Track (Interview Gold)

- **`rate_limit_hits_total`**: Total 429 responses
- **`rate_limit_by_user`**: Top users hitting limits
- **`rate_limit_by_endpoint`**: Which endpoints hit limits most
- **`requests_blocked_percentage`**: % requests blocked (security signal)

---

## 📝 Code References

- **Rate limiter middleware**: `libs/rateLimiting/middleware.ts` (to be created)
- **NGINX config**: `gateway/nginx.conf`
- **Redis**: Shared counter storage

---

## 💡 Implementation Example

```typescript
// libs/rateLimiting/middleware.ts
export function rateLimit(options: {
  windowMs: number;
  maxRequests: number;
  keyGenerator?: (req: Request) => string;
}) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const key = options.keyGenerator?.(req) ?? `rate:${req.ip}:${req.path}`;
    const count = await redis.incr(key);
    
    if (count === 1) {
      await redis.expire(key, Math.ceil(options.windowMs / 1000));
    }
    
    if (count > options.maxRequests) {
      res.status(429).json({
        error: 'rate_limit_exceeded',
        retryAfter: Math.ceil(options.windowMs / 1000)
      });
      res.setHeader('Retry-After', Math.ceil(options.windowMs / 1000));
      return;
    }
    
    next();
  };
}
```

---

**Next**: Test Circuit Breaker (file 28)

