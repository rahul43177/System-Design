# System Design Concept — API Gateway (NGINX)

## How to Test API Gateway

This guide shows **exactly how to test** NGINX API Gateway routing, load balancing, and request forwarding.

---

## 🧪 Testing Overview

**What we're testing**: NGINX gateway routing requests to backend services, load balancing, and request/response handling.

**Code Locations**:
- Gateway config: `gateway/nginx.conf`
- Services: `services/*/src/server.ts`

---

## ✅ Test Scenario 1: Request Routing

### Backend Testing

**Step 1**: Test product route
```bash
curl http://localhost:8081/products
# Gateway routes to product-service:3001
```

**Step 2**: Test checkout route
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"test","quantity":1}'
# Gateway routes to order-service:3002
```

**Step 3**: Test auth route
```bash
curl -X POST http://localhost:8081/token -d '{"userId":"test"}'
# Gateway routes to auth-service:3006
```

**Expected**: Gateway routes to correct upstream services

---

## ✅ Test Scenario 2: Load Balancing

### Backend Testing

**Step 1**: Start multiple instances (if configured)
```bash
# Start multiple product service instances
```

**Step 2**: Send multiple requests
```bash
for i in {1..10}; do
  curl http://localhost:8081/products &
done
wait
```

**Step 3**: Verify load distribution
```bash
# Check logs - requests distributed across instances
```

**Expected**: Requests distributed across instances

---

## ✅ Test Scenario 3: Health Check Routing

### Backend Testing

**Step 1**: Test health endpoints
```bash
curl http://localhost:8081/products/health
curl http://localhost:8081/checkout/health
```

**Expected**: Health checks routed correctly

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Service down | Stop upstream | Gateway returns 502 |
| Invalid route | Wrong path | Gateway returns 404 |
| Timeout | Slow service | Gateway times out |

---

## 📊 Verification Checklist

- [ ] Routes to correct services
- [ ] Load balancing works
- [ ] Health checks routed
- [ ] Error handling correct

---

## 📝 Code References

- **Gateway config**: `gateway/nginx.conf`

---

**Next**: Test Observability (file 22)
