# System Design Concept — Scalability Patterns

## How to Test Scalability Patterns

This guide shows **exactly how to test** horizontal scaling, caching, read replicas, and performance under load.

---

## 🧪 Testing Overview

**What we're testing**: Horizontal scaling, caching performance, and system behavior under load.

**Code Locations**:
- Caching: `libs/redis/cache.ts`
- Services: `services/*/src/server.ts`

---

## ✅ Test Scenario 1: Horizontal Scaling

### Architecture Overview

```
Client (curl / browser)
        |
        v
NGINX (Load Balancer :8081)
        |
        +--> product-service_1 (port 3001)
        +--> product-service_2 (port 3001)
        +--> product-service_3 (port 3001)
```

**Key Components**:
- **NGINX**: Acts as reverse proxy and load balancer
- **Docker Compose**: Manages service scaling and DNS resolution
- **Product Service**: Returns instance identity (hostname + PID) in responses

### Implementation Details

**1. Product Service Instance Identity**
- Each instance returns `instance.handledBy` (hostname) and `instance.pid` in responses
- Hostname is automatically set by Docker Compose: `product-service_<number>`
- Allows verification that requests are distributed across instances

**2. NGINX Load Balancing**
- Uses round-robin algorithm (default)
- Docker DNS automatically resolves `product-service` to ALL scaled instances
- NGINX upstream configuration in `gateway/nginx.conf`
- Upstream logging enabled for verification

**3. Docker Compose Configuration**
- `product-service` uses `expose` (not `ports`) to prevent port conflicts
- Services communicate internally via Docker network
- NGINX is the only public entry point

### Backend Testing

**Step 1**: Start multiple service instances
```bash
# Start 3 product service instances
docker compose up -d --scale product-service=3

# Wait for services to be healthy
sleep 10
```

**Step 2**: Verify instances are running
```bash
# Check running instances
docker compose ps product-service

# Should show 3 instances: product-service_1, product-service_2, product-service_3
```

**Step 3**: Send load and verify distribution
```bash
# Method 1: Use test script (recommended)
./test-horizontal-scaling.sh

# Method 2: Manual verification
for i in {1..20}; do
  curl -s http://localhost:8081/products?limit=1 | jq '.instance'
done
```

**Step 4**: Verify load distribution
```bash
# Check NGINX upstream logs
docker compose logs gateway | grep upstream

# Check individual container logs
docker compose logs product-service | grep "Handled by"

# View instance distribution
docker compose logs product-service | grep "handledBy"
```

**Expected Results**:
- Requests distributed across multiple instances
- Each response includes `instance.handledBy` showing different hostnames
- NGINX logs show requests going to different upstream servers
- Load is evenly distributed (round-robin)

### Verification Methods

**Method 1: Response Evidence (Easiest)**
```bash
for i in {1..10}; do
  curl -s http://localhost:8081/products?limit=1 | jq '.instance.handledBy'
done
```

**Expected Output**:
```
"product-service_1"
"product-service_2"
"product-service_3"
"product-service_1"
"product-service_2"
...
```

**Method 2: NGINX Upstream Logs**
```bash
docker compose logs gateway | grep "product-service"
```

**Expected Output**:
```
172.18.0.1 -> 172.18.0.4:3001 [timestamp] "GET /products HTTP/1.1" 200
172.18.0.1 -> 172.18.0.5:3001 [timestamp] "GET /products HTTP/1.1" 200
172.18.0.1 -> 172.18.0.6:3001 [timestamp] "GET /products HTTP/1.1" 200
```

**Method 3: Container Logs**
```bash
docker compose logs product-service | grep "Handled by"
```

**Expected Output**:
```
Handled by instance: product-service_1, PID: 1
Handled by instance: product-service_2, PID: 1
Handled by instance: product-service_3, PID: 1
```

### Scaling Commands

```bash
# Scale to 3 instances
docker compose up -d --scale product-service=3

# Scale to 5 instances
docker compose up -d --scale product-service=5

# Scale back to 1 instance
docker compose up -d --scale product-service=1
```

### Failure Testing

Test resilience by killing one instance:
```bash
# Kill one instance
docker compose kill product-service_2

# Continue sending requests - should still work
for i in {1..10}; do
  curl -s http://localhost:8081/products?limit=1 | jq '.instance.handledBy'
done

# Restart the killed instance
docker compose up -d --scale product-service=3
```

---

## ✅ Test Scenario 2: Cache Performance Under Load

### Backend Testing

**Step 1**: Measure without cache
```bash
docker stop interviewconcepts-redis-1
time for i in {1..100}; do curl http://localhost:8081/products & done; wait
# Note: Total time
```

**Step 2**: Measure with cache
```bash
docker start interviewconcepts-redis-1
curl http://localhost:8081/products  # Populate cache
time for i in {1..100}; do curl http://localhost:8081/products & done; wait
# Note: Total time (should be faster)
```

**Expected**: Cache improves performance under load

---

## ✅ Test Scenario 3: Database Connection Pooling

### Backend Testing

**Step 1**: Send concurrent requests
```bash
for i in {1..50}; do
  curl http://localhost:8081/products &
done
wait
```

**Step 2**: Verify no connection errors
```bash
# Check logs - no connection pool exhaustion
```

**Expected**: Connection pool handles concurrent requests

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| High load | 1000 requests | System handles gracefully |
| Cache hit rate | Many requests | High cache hit rate |
| Connection pool | Concurrent requests | No exhaustion |

---

## 📊 Verification Checklist

- [ ] Horizontal scaling works
- [ ] Cache improves performance
- [ ] Connection pooling effective
- [ ] System handles load

---

## 📝 Code References

- **Caching**: `libs/redis/cache.ts`
- **Services**: `services/*/src/server.ts`
- **NGINX Config**: `gateway/nginx.conf`
- **Docker Compose**: `docker-compose.yml`
- **Test Script**: `test-horizontal-scaling.sh`

---

## 🎯 Interview-Ready Explanation

> "I demonstrated horizontal scaling locally using NGINX as a reverse proxy in Docker Compose. The setup includes:
> 
> 1. **Product Service**: Returns instance identity (hostname + PID) in all responses to prove load distribution
> 2. **NGINX Load Balancer**: Configured with round-robin algorithm, automatically distributes requests across scaled instances
> 3. **Docker Compose Scaling**: Uses `--scale product-service=N` to create multiple instances
> 4. **Verification**: Multiple methods including response inspection, NGINX upstream logs, and container logs
> 
> This is **real horizontal scaling** - Docker DNS resolves service names to multiple IPs, NGINX upstream picks one per request, and requests are evenly distributed. I verified this by sending 20+ requests and confirming they were handled by different instances."

---

## 🔧 Configuration Files

### NGINX Upstream Configuration
```nginx
upstream product {
  server product-service:3001 max_fails=3 fail_timeout=30s;
}
```

### Docker Compose Service
```yaml
product-service:
  expose:
    - "3001"  # Internal only, accessed via NGINX
  environment:
    PORT: 3001
    # HOSTNAME automatically set by Docker Compose
```

### Product Service Response Format
```json
{
  "data": [...],
  "pagination": {...},
  "instance": {
    "handledBy": "product-service_1",
    "pid": 1
  }
}
```

---

**All testing guides complete!**
