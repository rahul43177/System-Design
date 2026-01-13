# System Design Concept — Microservices Architecture

## How to Test Microservices Architecture

This guide shows **exactly how to test** microservices communication, service independence, and distributed operations.

---

## 🧪 Testing Overview

**What we're testing**: Multiple independent services (product, order, inventory, payment, auth) communicating via API Gateway and message queues.

**Code Locations**:
- Services: `services/*/src/server.ts`
- Gateway: `gateway/nginx.conf`

---

## ✅ Test Scenario 1: Service Independence

### Backend Testing

**Step 1**: Stop one service
```bash
# Stop product service
docker stop <product-service-container>
```

**Step 2**: Verify other services still work
```bash
# Order service still works
curl http://localhost:8081/checkout
# Auth service still works
curl -X POST http://localhost:8081/token -d '{"userId":"test"}'
```

**Expected**: Services operate independently

---

## ✅ Test Scenario 2: Service Communication

### Backend Testing

**Step 1**: Test service-to-service calls
```bash
# Order service calls inventory and payment
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
```

**Step 2**: Verify all services involved
- Order service: Creates order
- Inventory service: Reserves stock
- Payment service: Charges payment

**Expected**: Services communicate correctly

---

## ✅ Test Scenario 3: API Gateway Routing

### Backend Testing

**Step 1**: Test gateway routes
```bash
# Products via gateway
curl http://localhost:8081/products

# Checkout via gateway
curl -X POST http://localhost:8081/checkout

# Auth via gateway
curl -X POST http://localhost:8081/token
```

**Expected**: Gateway routes to correct services

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Service down | Stop service | Other services work |
| Network partition | Isolate service | Graceful degradation |
| Service scaling | Multiple instances | Load balanced |

---

## 📊 Verification Checklist

- [ ] Services independent
- [ ] Service communication works
- [ ] Gateway routes correctly
- [ ] Services can scale independently

---

## 📝 Code References

- **Services**: `services/*/src/server.ts`
- **Gateway**: `gateway/nginx.conf`

---

**Next**: Test API Gateway (file 21)
