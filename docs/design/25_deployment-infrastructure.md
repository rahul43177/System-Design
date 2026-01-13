# System Design Concept — Deployment & Infrastructure

## How to Test Deployment & Infrastructure

This guide shows **exactly how to test** Docker deployment, Docker Compose orchestration, and infrastructure setup.

---

## 🧪 Testing Overview

**What we're testing**: Docker containerization, Docker Compose orchestration, and infrastructure services (PostgreSQL, Redis, RabbitMQ).

**Code Locations**:
- Dockerfile: `Dockerfile`
- Docker Compose: `docker-compose.yml`

---

## ✅ Test Scenario 1: Docker Build

### Backend Testing

**Step 1**: Build Docker image
```bash
docker build -t system-design-app .
# Should build successfully
```

**Step 2**: Verify image
```bash
docker images | grep system-design-app
# Should show image
```

**Expected**: Docker image builds successfully

---

## ✅ Test Scenario 2: Docker Compose Up

### Backend Testing

**Step 1**: Start all services
```bash
docker compose up -d
# Starts: postgres, redis, rabbitmq, gateway, services
```

**Step 2**: Verify services running
```bash
docker compose ps
# All services should be "Up"
```

**Step 3**: Test endpoints
```bash
curl http://localhost:8081/products
curl http://localhost:8081/checkout/health
```

**Expected**: All services running and accessible

---

## ✅ Test Scenario 3: Service Dependencies

### Backend Testing

**Step 1**: Stop dependency (e.g., PostgreSQL)
```bash
docker stop interviewconcepts-postgres-1
```

**Step 2**: Verify dependent services handle gracefully
```bash
curl http://localhost:8081/products
# Should handle database connection failure
```

**Expected**: Services handle dependency failures

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Container restart | Restart container | Service recovers |
| Network isolation | Isolate network | Services handle gracefully |
| Resource limits | Set limits | Services respect limits |

---

## 📊 Verification Checklist

- [ ] Docker build works
- [ ] Docker Compose starts all services
- [ ] Services communicate correctly
- [ ] Dependencies handled gracefully

---

## 📝 Code References

- **Dockerfile**: `Dockerfile`
- **Docker Compose**: `docker-compose.yml`

---

**Next**: Test Scalability (file 26)
