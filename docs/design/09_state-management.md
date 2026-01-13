# System Design Concept — State Management

## How to Test State Management

This guide shows **exactly how to test** state management across frontend, backend, and database.

---

## 🧪 Testing Overview

**What we're testing**: State management across layers - Frontend (React state, localStorage), Backend (stateless services), Database (source of truth).

**Code Locations**:
- Frontend state: `apps/frontend/src/App.tsx`
- Backend: Stateless services
- Database: `infra/postgres/`

---

## ✅ Test Scenario 1: Frontend State (React)

### Frontend Testing

**Step 1**: Open frontend
```bash
npm run dev:frontend
# Open http://localhost:3000
```

**Step 2**: Load products (state initialization)
- Products load on mount
- State stored in React component
- Check: Products displayed

**Step 3**: Update state (buy product)
- Click "Buy" button
- Checkout status updates
- Error state updates on failure

**Expected**: React state updates correctly

---

## ✅ Test Scenario 2: localStorage Persistence

### Frontend Testing

**Step 1**: Generate idempotency key
- Click "Buy" button
- Key stored in localStorage

**Step 2**: Refresh page
- Key persists in localStorage
- Check DevTools → Application → localStorage

**Step 3**: Complete checkout
- Key cleared on success
- Verify localStorage empty

**Expected**: Keys persist across refresh, cleared on success

---

## ✅ Test Scenario 3: Backend Stateless (JWT Token)

### Backend Testing

**Step 1**: Mint token
```bash
curl -X POST http://localhost:8081/token -d '{"userId":"test-user"}'
# Response: {"token":"..."}
```

**Step 2**: Use token (no server-side session)
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
curl -X POST http://localhost:8081/products \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Product","priceCents":1000}'
```

**Step 3**: Restart service
```bash
# Restart order service
# Token still valid (stateless)
```

**Expected**: Stateless authentication, no server-side sessions

---

## ✅ Test Scenario 4: Database as Source of Truth

### Backend Testing

**Step 1**: Create order
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"test","quantity":1}'
```

**Step 2**: Restart service
```bash
# Stop and restart order service
```

**Step 3**: Query database directly
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> SELECT * FROM orders ORDER BY created_at DESC LIMIT 1;
# Order persists (database is source of truth)
```

**Expected**: State persists in database, survives service restarts

---

## ✅ Test Scenario 5: Memory Cache (L1)

### Frontend Testing

**Step 1**: Load products
- First load: Network request
- Check Network tab: 1 request

**Step 2**: Re-render (toggle checkbox)
- No network request
- Products from memory cache

**Step 3**: Refresh page
- Memory cache cleared
- New network request

**Expected**: Memory cache prevents duplicate requests per session

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Page refresh | Refresh browser | State cleared, re-fetched |
| Service restart | Restart backend | State persists in database |
| Network failure | Disconnect network | Error state shown |
| Concurrent updates | Multiple tabs | Each tab independent state |
| Token expiration | Wait for expiry | Re-authenticate |

---

## 📊 Verification Checklist

- [ ] Frontend state updates correctly
- [ ] localStorage persists across refresh
- [ ] Backend is stateless
- [ ] Database is source of truth
- [ ] Memory cache works
- [ ] State survives service restarts

---

## 📝 Code References

- **Frontend state**: `apps/frontend/src/App.tsx`
- **Backend**: Stateless services
- **Database**: `infra/postgres/migrations/`

---

**Next**: Test Performance Optimization (file 10)
