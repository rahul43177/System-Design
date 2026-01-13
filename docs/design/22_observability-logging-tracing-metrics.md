# System Design Concept — Observability (Logging, Tracing, Metrics)

## How to Test Observability

This guide shows **exactly how to test** logging, distributed tracing, and metrics collection.

---

## 🧪 Testing Overview

**What we're testing**: Structured logging, trace ID propagation, and metrics collection across services.

**Code Locations**:
- Logging: `libs/logging/middleware.ts`
- Tracing: `libs/tracing/trace.ts`
- Metrics: `libs/metrics/middleware.ts`

---

## ✅ Test Scenario 1: Structured Logging

### Backend Testing

**Step 1**: Make request
```bash
curl http://localhost:8081/products
```

**Step 2**: Check logs
```bash
npm run dev:product
# Should show structured JSON logs with:
# - service name
# - timestamp
# - request details
```

**Expected**: Structured JSON logs

---

## ✅ Test Scenario 2: Trace ID Propagation

### Backend Testing

**Step 1**: Make request with trace ID
```bash
curl -H "X-Trace-Id: test-trace-123" http://localhost:8081/products
```

**Step 2**: Check logs across services
```bash
# Product service logs
# Order service logs (if called)
# Should show same trace ID
```

**Expected**: Trace ID propagated across services

---

## ✅ Test Scenario 3: Metrics Collection

### Backend Testing

**Step 1**: Make requests
```bash
for i in {1..10}; do
  curl http://localhost:8081/products &
done
wait
```

**Step 2**: Check metrics endpoint
```bash
curl http://localhost:3001/metrics
# Should show:
# - Request count
# - Latency (p50, p95, p99)
# - Error rate
```

**Expected**: Metrics collected and exposed

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Missing trace ID | No header | New trace ID generated |
| High volume | Many requests | Metrics aggregated |
| Error logging | Error request | Error logged with context |

---

## 📊 Verification Checklist

- [ ] Structured logs generated
- [ ] Trace ID propagated
- [ ] Metrics collected
- [ ] Error logging works

---

## 📝 Code References

- **Logging**: `libs/logging/middleware.ts`
- **Tracing**: `libs/tracing/trace.ts`
- **Metrics**: `libs/metrics/middleware.ts`

---

**Next**: Test Health Checks (file 23)
