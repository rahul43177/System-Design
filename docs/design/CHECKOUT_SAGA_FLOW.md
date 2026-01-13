# Checkout Saga Flow - Detailed Step-by-Step Explanation

## Overview

The **Saga Pattern (Orchestration)** coordinates a distributed transaction across multiple services (Inventory, Payment) to complete an order checkout. If any step fails, it executes **compensation** (rollback) operations to maintain data consistency.

---

## 🎯 High-Level Flow

```
Request → Create Order (PENDING) → Reserve Inventory → Charge Payment → Confirm Order (CONFIRMED)
                                                              ↓
                                                         If Failure
                                                              ↓
                                    Compensation: Refund Payment → Release Inventory → Mark Order (FAILED)
```

---

## 📋 Detailed Step-by-Step Flow

### **Phase 1: Request Reception & Validation**

**Location**: `services/order-service/src/server.ts` (lines 173-190)

1. **HTTP Request Arrives**
   ```
   POST /checkout-saga
   {
     "productId": "uuid",
     "quantity": 2,
     "amountCents": 2000  // optional, will fetch if not provided
   }
   ```

2. **Authentication Check**
   - `requireAuth()` middleware validates JWT token
   - Extracts user information from token

3. **Request Body Validation**
   - Validates `productId` (string), `quantity` (number)
   - Optional: `failPayment`, `failInventory`, `timeoutPayment`, `timeoutInventory` (for testing)

4. **Product Price Lookup** (if `amountCents` not provided)
   - Calls Product Service: `GET /products/{productId}`
   - Calculates: `amountCents = productPrice * quantity`
   - If product not found → Returns `404` error

5. **Generate Order ID**
   - Creates unique UUID: `orderId = randomUUID()`

---

### **Phase 2: Database Transaction Begins**

**Location**: `services/order-service/src/server.ts` (lines 195-199)

6. **Start Database Transaction**
   - Wraps entire saga in `withTx()` to ensure atomicity
   - All database operations happen within this transaction

7. **Create Order Record**
   ```sql
   INSERT INTO orders (id, product_id, quantity, status, created_at, updated_at)
   VALUES ($1, $2, $3, 'PENDING', NOW(), NOW())
   ```
   - Order status: **`PENDING`**
   - No `reservation_id` or `payment_id` yet (NULL)

---

### **Phase 3: Saga Orchestration - Success Path**

**Location**: `libs/saga/checkoutSaga.ts` (lines 62-124)

#### **Step 1: Reserve Inventory** 🏪

**Lines 67-81**

8. **Circuit Breaker Check**
   - Checks if Inventory Service circuit breaker is `OPEN`
   - If `OPEN`: Immediately fails (fast-fail, prevents cascading failures)
   - If `CLOSED` or `HALF_OPEN`: Proceeds

9. **HTTP Call to Inventory Service**
   ```
   POST {inventoryUrl}/inventory/reserve
   {
     "orderId": "uuid",
     "productId": "uuid",
     "quantity": 2,
     "fail": false,        // Testing flag
     "timeout": false       // Testing flag
   }
   ```

10. **Inventory Service Processing** (`services/inventory-service/src/server.ts`)
    - Validates product exists (checks `products` table)
    - Checks stock availability: `stock >= quantity`
    - If insufficient stock → Returns `409 Conflict`
    - If product not found → Returns `404 Not Found`
    - Creates reservation: `reservationId = randomUUID()`
    - Stores reservation in memory Map (in production, would be DB)
    - Returns: `{ "reservationId": "uuid" }`

11. **Store Reservation ID**
    - `reservationId = reserve.reservationId`
    - This ID will be used for compensation if payment fails

#### **Step 2: Charge Payment** 💳

**Lines 83-96**

12. **Circuit Breaker Check**
    - Checks Payment Service circuit breaker state
    - Same logic as inventory circuit breaker

13. **HTTP Call to Payment Service**
    ```
    POST {paymentUrl}/payments/charge
    {
      "orderId": "uuid",
      "amountCents": 2000,
      "fail": false,        // Testing flag
      "timeout": false      // Testing flag
    }
    ```

14. **Payment Service Processing** (`services/payment-service/src/server.ts`)
    - Creates payment record: `paymentId = randomUUID()`
    - Stores payment in memory Map
    - Returns: `{ "paymentId": "uuid" }`

15. **Store Payment ID**
    - `paymentId = charge.paymentId`
    - This ID will be used for refund if order fails later

#### **Step 3: Confirm Order** ✅

**Lines 98-124**

16. **Update Order Status**
    ```sql
    UPDATE orders 
    SET status = 'CONFIRMED', 
        reservation_id = $3, 
        payment_id = $4, 
        updated_at = NOW() 
    WHERE id = $1
    ```
    - Status changes: `PENDING` → **`CONFIRMED`**
    - Links `reservation_id` and `payment_id` to order

17. **Event Sourcing: Append Confirmed Event**
    ```typescript
    appendEvent(tx, {
      aggregateType: 'order',
      aggregateId: orderId,
      eventType: 'order.confirmed',
      payload: { orderId, reservationId, paymentId }
    })
    ```
    - Stores immutable event in `event_store` table
    - Enables audit trail and event replay
    - Uses optimistic locking (`expectedVersion`)

18. **Outbox Pattern: Queue Event for Publishing**
    ```typescript
    insertOutboxEvent(tx, {
      id: confirmedEvent.id,
      aggregateType: 'order',
      aggregateId: orderId,
      eventType: 'order.confirmed',
      routingKey: 'order.confirmed',
      payload: { orderId, reservationId, paymentId }
    })
    ```
    - Inserts into `outbox` table (same transaction)
    - Outbox worker will publish to RabbitMQ later
    - Ensures at-least-once delivery guarantee

19. **Transaction Commits**
    - All database changes commit atomically:
      - Order status updated
      - Event stored
      - Outbox event queued

20. **Return Success Response**
    ```json
    {
      "orderId": "uuid",
      "status": "CONFIRMED",
      "reservationId": "uuid",
      "paymentId": "uuid"
    }
    ```
    - HTTP Status: `201 Created`

---

### **Phase 4: Saga Orchestration - Failure Path with Compensation**

**Location**: `libs/saga/checkoutSaga.ts` (lines 125-189)

If **any step fails** (inventory reservation, payment charge, or database update), the saga enters compensation mode.

#### **Failure Detection**

21. **Exception Caught**
    - Any error in Steps 8-19 triggers `catch` block
    - Error logged with context: `{ orderId, error, reservationId, paymentId }`

#### **Compensation: Reverse Operations** (Best-Effort)

**Lines 132-156**

22. **Refund Payment** (if payment was charged)
    ```typescript
    if (paymentId) {
      POST {paymentUrl}/payments/refund
      { "paymentId": "uuid" }
    }
    ```
    - Only executes if `paymentId` exists (payment step succeeded)
    - If refund fails → Logs warning, continues compensation
    - **Best-effort**: Doesn't fail entire compensation if refund fails

23. **Release Inventory Reservation** (if inventory was reserved)
    ```typescript
    if (reservationId) {
      POST {inventoryUrl}/inventory/release
      { "reservationId": "uuid" }
    }
    ```
    - Only executes if `reservationId` exists (inventory step succeeded)
    - Removes reservation from inventory service
    - If release fails → Logs warning, continues

24. **Update Order Status to FAILED**
    ```sql
    UPDATE orders 
    SET status = 'FAILED', 
        updated_at = NOW() 
    WHERE id = $1
    ```
    - Status: `PENDING` → **`FAILED`**
    - Note: `reservation_id` and `payment_id` remain NULL (compensation handled externally)

25. **Event Sourcing: Append Failed Event**
    ```typescript
    appendEvent(tx, {
      aggregateType: 'order',
      aggregateId: orderId,
      eventType: 'order.failed',
      payload: {
        orderId,
        error: errorMessage,
        compensationErrors: [...]
      }
    })
    ```
    - Records failure reason and compensation errors
    - Enables debugging and audit trail

26. **Outbox Pattern: Queue Failed Event**
    - Same as Step 18, but with `order.failed` event
    - Notifies other services about order failure

27. **Transaction Commits**
    - Order marked as FAILED
    - Failure event stored
    - Outbox event queued

28. **Return Failure Response**
    ```json
    {
      "orderId": "uuid",
      "status": "FAILED"
    }
    ```
    - HTTP Status: `409 Conflict`

---

## 🔄 Compensation Scenarios

### **Scenario A: Inventory Reservation Fails**
```
Step 1 (Reserve) → ❌ FAILS
Step 2 (Charge) → ⏭️ SKIPPED (never executed)
Compensation → ⏭️ NONE NEEDED (nothing to rollback)
Result → Order marked FAILED
```

### **Scenario B: Payment Charge Fails**
```
Step 1 (Reserve) → ✅ SUCCESS (reservationId stored)
Step 2 (Charge) → ❌ FAILS
Compensation → 🔄 Release Inventory Reservation
Result → Order marked FAILED, inventory released
```

### **Scenario C: Database Update Fails**
```
Step 1 (Reserve) → ✅ SUCCESS
Step 2 (Charge) → ✅ SUCCESS
Step 3 (Confirm) → ❌ FAILS (DB error)
Compensation → 🔄 Refund Payment + Release Inventory
Result → Order marked FAILED, both compensated
```

---

## 🛡️ Resilience Patterns Used

### **1. Circuit Breaker**
- **Purpose**: Prevents cascading failures
- **Implementation**: Redis-backed circuit breaker
- **States**:
  - `CLOSED`: Normal operation
  - `OPEN`: Failing fast (after 5 failures)
  - `HALF_OPEN`: Testing recovery (after 30s timeout)

### **2. Timeout Protection**
- **Purpose**: Prevents hanging requests
- **Implementation**: `fetchWithTimeout()` wrapper
- **Default**: Configurable HTTP timeout

### **3. Transaction Management**
- **Purpose**: Ensures atomicity
- **Implementation**: PostgreSQL transaction (`withTx`)
- **Scope**: Order update + Event store + Outbox (all in one transaction)

### **4. Event Sourcing**
- **Purpose**: Immutable audit trail
- **Implementation**: `event_store` table
- **Benefits**: Can replay events, debug issues, rebuild state

### **5. Outbox Pattern**
- **Purpose**: Reliable event publishing
- **Implementation**: `outbox` table + worker
- **Benefits**: Guarantees at-least-once delivery, no lost events

---

## 📊 Database State Transitions

### **Order Table**
```
PENDING (initial) → CONFIRMED (success)
                 → FAILED (with compensation)
```

### **Event Store**
```
order.created → order.confirmed (success path)
             → order.failed (failure path)
```

---

## 🔍 Key Design Decisions

1. **Orchestration vs Choreography**
   - **Chosen**: Orchestration (centralized coordinator)
   - **Reason**: Easier to understand, debug, and maintain

2. **Compensation Order**
   - **Payment refund FIRST** (reverse chronological order)
   - **Then** inventory release
   - **Reason**: Payment is more critical, refund first

3. **Best-Effort Compensation**
   - Compensation failures are logged but don't fail the saga
   - **Reason**: Prevents compensation failures from blocking order failure recording

4. **Same Transaction for Order + Events**
   - Order update, event store, and outbox in one transaction
   - **Reason**: Ensures consistency - if order updates, events are guaranteed

---

## 🧪 Testing Scenarios

See `test-saga.sh` for comprehensive tests:

1. ✅ **Happy Path**: All steps succeed
2. ❌ **Inventory Failure**: Reservation fails → No compensation needed
3. ❌ **Payment Failure**: Charge fails → Inventory released
4. ⏱️ **Timeout**: Service timeout → Compensation executed
5. 🔄 **Concurrent Sagas**: Multiple orders → Each independent
6. 📦 **Insufficient Stock**: Stock check fails → Order fails
7. 🔧 **Compensation Failure**: Refund/release fails → Logged, order still fails

---

## 📝 Code References

- **Saga Implementation**: `libs/saga/checkoutSaga.ts`
- **API Endpoint**: `services/order-service/src/server.ts` (line 173)
- **Inventory Service**: `services/inventory-service/src/server.ts`
- **Payment Service**: `services/payment-service/src/server.ts`
- **Circuit Breaker**: `libs/circuitBreaker/circuitBreaker.ts`
- **Event Store**: `libs/eventSourcing/eventStore.ts`
- **Outbox**: `libs/outbox/outbox.ts`

---

## 🎓 Learning Points

1. **Distributed Transactions**: Saga pattern replaces 2PC for microservices
2. **Compensation**: Must be idempotent and best-effort
3. **Resilience**: Circuit breakers, timeouts, retries protect against failures
4. **Observability**: Event sourcing provides complete audit trail
5. **Reliability**: Outbox pattern ensures no lost events

---

**Next**: See `docs/design/17_saga-pattern-orchestration.md` for testing guide.

