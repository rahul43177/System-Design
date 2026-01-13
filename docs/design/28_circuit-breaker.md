# System Design Concept — Circuit Breaker

## How to Test Circuit Breaker

This guide shows **exactly how to test** circuit breaker pattern with step-by-step scenarios, edge cases, and failure handling.

---

## 🧪 Testing Overview

**What we're testing**: Circuit breaker pattern to prevent cascading failures - states: CLOSED (normal), OPEN (fail fast), HALF-OPEN (trial requests).

**Code Locations**:
- Circuit breaker: `libs/circuitBreaker/circuitBreaker.ts` (to be created)
- Usage: Service-to-service calls (e.g., order → payment service)

---

## ✅ Test Scenario 1: Circuit Opens on Failures

### Backend Testing

**Step 1**: Start services
```bash
docker compose up -d postgres redis rabbitmq
npm run dev:order
npm run dev:payment
```

**Step 2**: Normal operation (CLOSED state)
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
# Should succeed (circuit CLOSED)
```

**Step 3**: Stop payment service (simulate failure)
```bash
docker stop interviewconcepts-payment-service-1
```

**Step 4**: Trigger failures (threshold: 5 failures)
```bash
for i in {1..5}; do
  curl -X POST http://localhost:8081/checkout \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
done
# First 5: Slow failures (timeout)
```

**Step 5**: Verify circuit OPEN
```bash
curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
# Should fail instantly (circuit OPEN, no call to payment service)
```

**Expected Result**:
- First failures: Slow (actual service calls)
- After threshold: Fast failure (circuit OPEN)
- No cascading failures

---

## ✅ Test Scenario 2: Circuit Half-Open Recovery

### Backend Testing

**Step 1**: Circuit is OPEN (from previous test)
```bash
# Circuit already OPEN from 5 failures
```

**Step 2**: Wait for recovery timeout (e.g., 30 seconds)
```bash
sleep 31
# Circuit transitions to HALF-OPEN
```

**Step 3**: Restart payment service
```bash
docker start interviewconcepts-payment-service-1
```

**Step 4**: Trial request (HALF-OPEN state)
```bash
curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
# Trial request - if succeeds, circuit CLOSES
```

**Step 5**: Verify circuit CLOSED
```bash
curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
# Should succeed (circuit CLOSED)
```

**Expected Result**:
- After timeout: Circuit HALF-OPEN
- Trial request tests recovery
- Success: Circuit CLOSES
- Failure: Circuit OPENS again

---

## ✅ Test Scenario 3: Per-Dependency Circuit Breakers

### Backend Testing

**Step 1**: Test inventory service circuit
```bash
docker stop interviewconcepts-inventory-service-1

for i in {1..5}; do
  curl -X POST http://localhost:8081/checkout \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
done
# Inventory circuit opens
```

**Step 2**: Payment service still works
```bash
docker start interviewconcepts-inventory-service-1
docker stop interviewconcepts-payment-service-1

# Payment circuit opens independently
```

**Expected Result**:
- Each dependency has own circuit
- One circuit open doesn't affect others
- Independent failure handling

---

## ✅ Test Scenario 4: Frontend Circuit Breaker Display

### Frontend Testing

**Step 1**: Open frontend
```bash
npm run dev:frontend
# Open http://localhost:3000
```

**Step 2**: Trigger circuit open
- Stop payment service
- Click "Buy" multiple times
- Circuit opens

**Step 3**: Verify UI feedback
- Show banner: "Payments temporarily unavailable"
- Disable checkout button
- Show estimated recovery time

**Expected Result**:
- Clear error message
- UI prevents further attempts
- Recovery indication

---

## ✅ Test Scenario 5: Circuit Breaker Metrics

### Backend Testing

**Step 1**: Monitor circuit state changes
```bash
# Check metrics endpoint
curl http://localhost:3002/metrics | grep circuit
# Should show:
# circuit_open_total{service="payment"} 1
# circuit_state{service="payment"} 1 (1=OPEN)
```

**Step 2**: Track failure rate
```bash
# Check logs for circuit transitions
npm run dev:order
# Look for: circuit_opened, circuit_closed, circuit_half_open
```

**Expected Result**:
- Metrics track circuit state
- Failure rate monitored
- State transitions logged

---

## ✅ Test Scenario 6: No Retries When Circuit Open

### Backend Testing

**Step 1**: Circuit is OPEN
```bash
# Payment service down, circuit OPEN
```

**Step 2**: Verify no retries
```bash
curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
# Should fail instantly, no retry attempts
```

**Step 3**: Check logs
```bash
# Should NOT see retry attempts
# Should see: circuit_open, failing fast
```

**Expected Result**:
- No retries when circuit OPEN
- Instant failure response
- Prevents retry storms

---

## 🎯 Frontend Testing Scenarios

### Scenario A: Circuit Open UI

**Steps**:
1. Trigger circuit open
2. Verify error banner displayed
3. Check button disabled
4. Wait for recovery
5. Verify UI updates

**Expected**: Clear feedback, prevents user frustration

---

### Scenario B: Graceful Degradation

**Steps**:
1. Payment circuit open
2. Show alternative payment methods
3. Allow order creation without payment
4. Process payment later

**Expected**: System degrades gracefully

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Partial outage | One service down | Circuit opens for that service only |
| Retry loops | Circuit open | No retries, fail fast |
| Recovery | Service restored | Half-open trial, then close |
| Concurrent requests | Multiple requests | All fail fast when OPEN |
| Threshold edge | 4 failures then success | Circuit stays CLOSED |

---

## 📊 Verification Checklist

- [ ] Circuit opens after failure threshold
- [ ] Fail fast when OPEN (no service calls)
- [ ] Half-open state after timeout
- [ ] Trial request tests recovery
- [ ] Circuit closes on success
- [ ] Per-dependency circuits work
- [ ] Frontend shows circuit state
- [ ] No retries when OPEN

---

## 🐛 Debugging Tips

### Check Circuit State
```bash
# Check Redis for circuit state
docker exec -it interviewconcepts-redis-1 redis-cli
> GET circuit:payment:state
# Should show: CLOSED, OPEN, or HALF_OPEN
```

### Monitor Circuit Transitions
```bash
npm run dev:order
# Look for: circuit_opened, circuit_closed, circuit_half_open logs
```

### Test Recovery
```bash
# Manually reset circuit (for testing)
docker exec -it interviewconcepts-redis-1 redis-cli
> DEL circuit:payment:*
# Next request will test service
```

---

## 📊 Metrics to Track (Interview Gold)

- **`circuit_open_total`**: Total circuit opens
- **`circuit_state`**: Current state (0=CLOSED, 1=OPEN, 2=HALF_OPEN)
- **`dependency_failure_rate`**: Failure rate per dependency
- **`mean_time_to_recovery`**: MTTR (time from OPEN to CLOSED)

---

## 📝 Code References

- **Circuit breaker**: `libs/circuitBreaker/circuitBreaker.ts` (to be created)
- **Usage**: Service-to-service calls in `libs/saga/checkoutSaga.ts`

---

## 💡 Implementation Example

```typescript
// libs/circuitBreaker/circuitBreaker.ts
class CircuitBreaker {
  failures = 0;
  state: 'CLOSED' | 'OPEN' | 'HALF_OPEN' = 'CLOSED';
  threshold = 5;
  timeout = 30000; // 30s

  async call<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === 'OPEN') {
      throw new Error('Circuit breaker is OPEN');
    }

    try {
      const result = await fn();
      this.failures = 0;
      if (this.state === 'HALF_OPEN') {
        this.state = 'CLOSED';
      }
      return result;
    } catch (error) {
      this.failures++;
      if (this.failures >= this.threshold) {
        this.state = 'OPEN';
        setTimeout(() => {
          this.state = 'HALF_OPEN';
        }, this.timeout);
      }
      throw error;
    }
  }
}
```

---

**Next**: Test Timeouts & Backpressure (file 29)

