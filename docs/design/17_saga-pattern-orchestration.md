# System Design Concept — Saga Pattern (Orchestration)

## How to Test Saga Pattern

This guide shows **exactly how to test** the Saga pattern implementation with step-by-step scenarios, edge cases, and compensation verification.

---

## 🧪 Testing Overview

**What we're testing**: Distributed transaction orchestration with compensation (rollback) on failure - checkout saga coordinates inventory reservation and payment.

**Code Locations**:
- Saga implementation: `libs/saga/checkoutSaga.ts`
- Usage: `services/order-service/src/server.ts` (checkout endpoint)

---

## ✅ Test Scenario 1: Successful Saga (Happy Path)

### Backend Testing

**Step 1**: Start all services
```bash
docker compose up -d postgres redis rabbitmq
npm run dev:order
npm run dev:inventory
npm run dev:payment
```

**Step 2**: Create product and user
```bash
TOKEN=$(curl -s -X POST http://localhost:8081/token \
  -H "Content-Type: application/json" \
  -d '{"userId":"test"}' | jq -r .token)

# Create product
curl -X POST http://localhost:8081/products \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Test Product","priceCents":1000}'
PRODUCT_ID=$(curl -s http://localhost:8081/products | jq -r '.data[0].id')
```

**Step 3**: Execute checkout saga
```bash
curl -X POST http://localhost:8081/checkout-saga \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}" | jq '.'
# Response: {"orderId":"...","status":"CONFIRMED"}
```

**Step 4**: Verify all steps completed
```bash
# Check order status
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT id, status, reservation_id, payment_id FROM orders ORDER BY created_at DESC LIMIT 1;
# Should show: status='CONFIRMED', reservation_id IS NOT NULL, payment_id IS NOT NULL
```

**Expected Result**:
- Inventory reserved
- Payment charged
- Order confirmed
- All steps completed successfully

---

## ✅ Test Scenario 2: Inventory Failure (Compensation)

### Backend Testing

**Step 1**: Trigger inventory failure
```bash
TOKEN=$(curl -s -X POST http://localhost:8081/token \
  -H "Content-Type: application/json" \
  -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl -s http://localhost:8081/products | jq -r '.data[0].id')

# Use invalid product or insufficient stock
curl -X POST http://localhost:8081/checkout-saga \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"00000000-0000-0000-0000-000000000000\",\"quantity\":1}" | jq '.'
# Response: {"orderId":"...","status":"FAILED"}
```

**Step 2**: Verify order status
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT id, status, reservation_id, payment_id FROM orders ORDER BY created_at DESC LIMIT 1;
# Should show: status='FAILED', reservation_id IS NULL, payment_id IS NULL
```

**Expected Result**:
- Inventory step failed
- No payment attempted
- Order marked as FAILED
- No compensation needed (nothing to rollback)

---

## ✅ Test Scenario 3: Payment Failure (Compensation)

### Backend Testing

**Step 1**: Trigger payment failure
```bash
TOKEN=$(curl -s -X POST http://localhost:8081/token \
  -H "Content-Type: application/json" \
  -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl -s http://localhost:8081/products | jq -r '.data[0].id')

# Checkout with failPayment flag
curl -X POST http://localhost:8081/checkout-saga \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1,\"failPayment\":true}" | jq '.'
# Response: {"orderId":"...","status":"FAILED"}
```

**Step 2**: Verify compensation executed
```bash
# Check order status
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT id, status, reservation_id, payment_id FROM orders ORDER BY created_at DESC LIMIT 1;
# Should show: status='FAILED', reservation_id IS NOT NULL, payment_id IS NULL

# Check inventory service logs (should show release call)
# Inventory reservation should be released
```

**Expected Result**:
- Inventory reserved successfully
- Payment failed
- Reservation released (compensation)
- Order marked as FAILED

---

## ✅ Test Scenario 4: Partial Failure Recovery

### Backend Testing

**Step 1**: Simulate network failure during payment
```bash
# Stop payment service mid-saga
docker stop interviewconcepts-payment-service-1

TOKEN=$(curl -s -X POST http://localhost:8081/token \
  -H "Content-Type: application/json" \
  -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl -s http://localhost:8081/products | jq -r '.data[0].id')

curl -X POST http://localhost:8081/checkout-saga \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}" | jq '.'
# Response: Error (payment service unavailable)

# Restart payment service
docker start interviewconcepts-payment-service-1
```

**Step 2**: Verify compensation
```bash
# Check that reservation was released
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT id, status FROM orders ORDER BY created_at DESC LIMIT 1;
# Should show: status='FAILED'
```

**Expected Result**:
- Inventory reserved
- Payment failed (service down)
- Reservation released
- Order failed gracefully

---

## ✅ Test Scenario 5: Concurrent Sagas

### Backend Testing

**Step 1**: Send multiple concurrent checkout requests
```bash
TOKEN=$(curl -s -X POST http://localhost:8081/token \
  -H "Content-Type: application/json" \
  -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl -s http://localhost:8081/products | jq -r '.data[0].id')

for i in {1..5}; do
  curl -X POST http://localhost:8081/checkout-saga \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}" | jq '.' &
done
wait
```

**Step 2**: Verify all orders processed
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT COUNT(*) FROM orders WHERE status IN ('CONFIRMED', 'FAILED');
# Should show 5 orders
```

**Expected Result**:
- All sagas execute independently
- Each has own transaction
- Compensation isolated per saga
- No interference between sagas

---

## 🎯 Frontend Testing Scenarios

### Scenario A: Successful Checkout

**Steps**:
1. Open `http://localhost:3000`
2. Click "Buy" on a product (uses `/checkout` endpoint - async pattern)
3. For saga testing, use API directly: `POST /checkout-saga` with productId and quantity
4. Verify success message
5. Check order status in database

**Expected**: Order confirmed, all steps completed

---

### Scenario B: Payment Failure Handling

**Steps**:
1. Stop payment service
2. Click "Buy"
3. Verify error message
4. Check compensation executed

**Expected**: Order failed, inventory released

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Inventory failure | Invalid product or `failInventory: true` | Order fails, no compensation |
| Payment failure | `failPayment: true` or payment service down | Reservation released, order fails |
| Network timeout | `timeoutInventory: true` or `timeoutPayment: true` | Timeout, compensation executed |
| Insufficient stock | Quantity > available stock | Order fails, no compensation |
| Concurrent sagas | Multiple checkouts | Each saga independent |
| Partial failure | Service stops mid-saga | Compensation for completed steps |
| Compensation failure | Release/refund fails | Logged, best-effort compensation |

---

## 📊 Verification Checklist

- [ ] Successful saga completes all steps
- [ ] Inventory failure prevents payment
- [ ] Payment failure triggers compensation
- [ ] Reservation released on payment failure
- [ ] Concurrent sagas don't interfere
- [ ] Order status reflects saga outcome
- [ ] Compensation is best-effort

---

## 🐛 Debugging Tips

### Check Order Status
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT id, status, reservation_id, payment_id, created_at FROM orders ORDER BY created_at DESC;
```

### Monitor Service Logs
```bash
# Order service
npm run dev:order

# Inventory service
npm run dev:inventory

# Payment service
npm run dev:payment
```

### Check Event Store
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT * FROM event_store WHERE aggregate_type='order' ORDER BY created_at DESC LIMIT 10;
```

---

## 📝 Code References

- **Saga implementation**: `libs/saga/checkoutSaga.ts`
- **Usage**: `services/order-service/src/server.ts` (`/checkout-saga` endpoint)
- **Test script**: `test-saga.sh` (comprehensive test suite)

## 🚀 Quick Test

Run the comprehensive test script:
```bash
./test-saga.sh
```

This script tests all scenarios automatically:
- Successful saga
- Inventory failures (invalid product, insufficient stock, fail flag)
- Payment failures with compensation
- Timeout scenarios
- Concurrent sagas
- Compensation failure handling

---

**Next**: Test CQRS (file 18)
