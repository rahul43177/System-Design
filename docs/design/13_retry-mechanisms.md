# System Design Concept — Retry Mechanisms

## How to Test Retry Mechanisms

This guide shows **exactly how to test** retry mechanisms with exponential backoff and idempotency.

---

## 🧪 Testing Overview

**What we're testing**: Retry logic with exponential backoff, idempotency keys, and timeout handling.

**Code Locations**:
- Frontend retry: `apps/frontend/src/App.tsx` (`checkoutWithRetry`)
- Backend idempotency: `libs/idempotency/middleware.ts`

---

## ✅ Test Scenario 1: Network Timeout Retry

### Frontend Testing

**Step 1**: Open frontend
```bash
npm run dev:frontend
# Open http://localhost:3000
```

**Step 2**: Enable timeout simulation
- Check "Simulate one network timeout on next checkout"

**Step 3**: Click "Buy"
- First request: Timeout (1ms)
- Auto-retry: Succeeds (5s timeout)
- Same idempotency key used

**Step 4**: Check Network tab
- Should see 2 requests
- Both have same `Idempotency-Key`
- Second succeeds

**Expected**: Retry with same key, succeeds on second attempt

---

## ✅ Test Scenario 2: Exponential Backoff

### Backend Testing

**Step 1**: Check retry delay
```typescript
// In apps/frontend/src/App.tsx
// Retry delay: 250 * attempt
// Attempt 1: 250ms
// Attempt 2: 500ms
// Attempt 3: 750ms
```

**Step 2**: Test multiple retries
- Simulate 2 timeouts
- Verify delays increase

**Expected**: Backoff increases with each retry

---

## ✅ Test Scenario 3: Max Retries

### Frontend Testing

**Step 1**: Stop order service
```bash
# Kill order service
```

**Step 2**: Click "Buy"
- Retries 3 times
- Then shows error

**Expected**: Max 3 retries, then error

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Network timeout | Simulate timeout | Retry with same key |
| Service down | Stop service | Max retries then error |
| Partial failure | Some requests succeed | Idempotency prevents duplicates |
| Concurrent retries | Multiple tabs | Each retries independently |

---

## 📊 Verification Checklist

- [ ] Retry on timeout
- [ ] Exponential backoff
- [ ] Max retries enforced
- [ ] Idempotency key reused
- [ ] Error shown after max retries

---

## 📝 Code References

- **Frontend retry**: `apps/frontend/src/App.tsx` (lines 82-129)
- **Idempotency**: `libs/idempotency/middleware.ts`

---

**Next**: Test Distributed Locks (file 15)
