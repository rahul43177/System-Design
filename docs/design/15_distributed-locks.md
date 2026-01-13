# System Design Concept — Distributed Locks

## How to Test Distributed Locks

This guide shows **exactly how to test** Redis-based distributed locks for concurrent operations.

---

## 🧪 Testing Overview

**What we're testing**: Redis-based distributed locks preventing concurrent processing of same resource.

**Code Locations**:
- Lock implementation: `libs/locks/redisLock.ts`
- Usage: `libs/idempotency/middleware.ts` (leader election)

---

## ✅ Test Scenario 1: Concurrent Request Locking

### Backend Testing

**Step 1**: Start services
```bash
docker compose up -d redis
npm run dev:order
```

**Step 2**: Send concurrent requests with same idempotency key
```bash
KEY=$(uuidgen)
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)

for i in {1..5}; do
  curl -X POST http://localhost:8081/checkout \
    -H "Idempotency-Key: $KEY" \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d '{"productId":"test","quantity":1}' &
done
wait
```

**Step 3**: Verify lock behavior
```bash
# Check Redis for lock key
docker exec -it interviewconcepts-redis-1 redis-cli
> GET idem:lock:$KEY
# Should show lock acquired by one request
```

**Expected**: One request acquires lock, others wait

---

## ✅ Test Scenario 2: Lock Expiration

### Backend Testing

**Step 1**: Acquire lock
```bash
KEY=$(uuidgen)
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)

curl -X POST http://localhost:8081/checkout \
  -H "Idempotency-Key: $KEY" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"test","quantity":1}'
```

**Step 2**: Check lock TTL
```bash
docker exec -it interviewconcepts-redis-1 redis-cli
> TTL idem:lock:$KEY
# Should show remaining seconds (max 30s)
```

**Expected**: Lock expires after TTL

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Concurrent requests | Same key | One acquires lock |
| Lock expiration | Wait for TTL | Lock released |
| Redis down | Stop Redis | System degrades gracefully |

---

## 📊 Verification Checklist

- [ ] Lock prevents concurrent processing
- [ ] Lock expires after TTL
- [ ] Graceful degradation on Redis failure

---

## 📝 Code References

- **Lock implementation**: `libs/locks/redisLock.ts`
- **Usage**: `libs/idempotency/middleware.ts` (line 141)

---

**Next**: Test Event Sourcing (file 19)
