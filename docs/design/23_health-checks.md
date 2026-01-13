# System Design Concept — Health Checks

## How to Test Health Checks

This guide shows **exactly how to test** health check endpoints for service monitoring.

---

## 🧪 Testing Overview

**What we're testing**: Health check endpoints that return service status for monitoring and load balancing.

**Code Locations**:
- Health endpoints: `services/*/src/server.ts` (`GET /health`)

---

## ✅ Test Scenario 1: Health Check Endpoints

### Backend Testing

**Step 1**: Test product service health
```bash
curl http://localhost:3001/health
# Response: {"service":"product-service","status":"ok"}
```

**Step 2**: Test order service health
```bash
curl http://localhost:3002/health
# Response: {"service":"order-service","status":"ok"}
```

**Step 3**: Test via gateway
```bash
curl http://localhost:8081/products/health
curl http://localhost:8081/checkout/health
```

**Expected**: All services return health status

---

## ✅ Test Scenario 2: Service Down Detection

### Backend Testing

**Step 1**: Stop service
```bash
docker stop <service-container>
```

**Step 2**: Health check fails
```bash
curl http://localhost:3001/health
# Should timeout or return error
```

**Expected**: Health check detects service down

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Service healthy | GET /health | Returns ok |
| Service down | Stop service | Health check fails |
| Database down | Stop DB | Health check may fail |

---

## 📊 Verification Checklist

- [ ] Health endpoints respond
- [ ] Service status correct
- [ ] Down service detected

---

## 📝 Code References

- **Health endpoints**: `services/*/src/server.ts` (`GET /health`)

---

**Next**: Test Database Migrations (file 24)
