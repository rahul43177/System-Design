# Load Balancing Implementation Guide

## ✅ Current Implementation

### NGINX Load Balancing Configuration

The application uses **NGINX as a load balancer** with upstream blocks configured for all services.

**Location**: `gateway/nginx.conf`

### Load Balancing Methods

1. **Round-Robin** (default) - Distributes requests evenly across servers
   - Used for: `product`, `order_query`, `inventory`, `auth`
   
2. **Least Connections** - Routes to server with fewest active connections
   - Used for: `order`, `payment` (write-heavy operations)

### Health Checks

Each upstream server has health check configuration:
- `max_fails=3` - Mark server as down after 3 failures
- `fail_timeout=30s` - Retry after 30 seconds

### Current Status

**Single Instance Mode**: Each upstream currently has one server entry (no load balancing active)

**Multi-Instance Mode**: Load balancing automatically activates when you scale services

## 🚀 How to Enable Load Balancing

### Option 1: Docker Compose Scaling (Recommended)

Scale services using Docker Compose:

```bash
# Scale product service to 3 instances
docker-compose up -d --scale product-service=3

# Scale order service to 2 instances
docker-compose up -d --scale order-service=2

# Scale multiple services
docker-compose up -d --scale product-service=3 --scale order-service=2
```

NGINX will automatically detect and load balance across all instances.

### Option 2: Manual NGINX Configuration

Add multiple server entries to upstream blocks:

```nginx
upstream product {
  server product-service:3001 max_fails=3 fail_timeout=30s;
  server product-service-2:3001 max_fails=3 fail_timeout=30s;
  server product-service-3:3001 max_fails=3 fail_timeout=30s;
}
```

### Option 3: Weighted Load Balancing

Distribute traffic unevenly (e.g., 70% to primary, 30% to secondary):

```nginx
upstream product {
  server product-service:3001 weight=7 max_fails=3 fail_timeout=30s;
  server product-service-2:3001 weight=3 max_fails=3 fail_timeout=30s;
}
```

### Option 4: Session Affinity (Sticky Sessions)

Use `ip_hash` for session affinity:

```nginx
upstream auth {
  ip_hash;  # Same client always goes to same server
  server auth-service:3006 max_fails=3 fail_timeout=30s;
  server auth-service-2:3006 max_fails=3 fail_timeout=30s;
}
```

## 🧪 Testing Load Balancing

### Test 1: Verify Load Distribution

```bash
# Scale product service
docker-compose up -d --scale product-service=3

# Send multiple requests
for i in {1..30}; do
  curl http://localhost:8081/products &
done
wait

# Check logs - requests should be distributed across 3 instances
docker-compose logs product-service | grep "product-service running"
```

### Test 2: Health Check Failover

```bash
# Scale to 2 instances
docker-compose up -d --scale product-service=2

# Stop one instance
docker-compose stop product-service-1

# Send requests - should only hit remaining instance
for i in {1..10}; do
  curl http://localhost:8081/products
done

# Restart stopped instance
docker-compose start product-service-1

# Requests should distribute again
```

### Test 3: Least Connections Method

```bash
# Scale order service
docker-compose up -d --scale order-service=3

# Send concurrent requests
for i in {1..50}; do
  curl -X POST http://localhost:8081/checkout \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d '{"productId":"test","quantity":1}' &
done
wait

# NGINX routes to server with fewest connections
```

## 📊 Load Balancing Methods Explained

### Round-Robin (Default)

**How it works**: Distributes requests sequentially across servers

**Best for**: 
- Stateless services
- Read-heavy workloads
- Equal server capacity

**Example**:
```
Request 1 → Server 1
Request 2 → Server 2
Request 3 → Server 3
Request 4 → Server 1 (cycle repeats)
```

### Least Connections

**How it works**: Routes to server with fewest active connections

**Best for**:
- Long-running requests
- Write-heavy operations
- Variable request processing times

**Example**:
```
Server 1: 5 active connections
Server 2: 2 active connections ← Next request goes here
Server 3: 8 active connections
```

### IP Hash (Session Affinity)

**How it works**: Same client IP always goes to same server

**Best for**:
- Stateful sessions
- Caching benefits
- Sticky sessions required

**Example**:
```
Client 192.168.1.100 → Always Server 1
Client 192.168.1.101 → Always Server 2
```

### Weighted Round-Robin

**How it works**: Distributes based on server weights

**Best for**:
- Unequal server capacity
- Gradual rollout (canary)
- Traffic splitting

**Example**:
```
Server 1 (weight=7): 70% of traffic
Server 2 (weight=3): 30% of traffic
```

## 🔧 Advanced Configuration

### Active Health Checks (NGINX Plus)

For NGINX Plus (paid version), you can configure active health checks:

```nginx
upstream product {
  server product-service:3001;
  
  # Active health checks
  health_check interval=5s fails=3 passes=2;
}
```

### Backup Servers

Mark servers as backup (only used when primary is down):

```nginx
upstream product {
  server product-service:3001;
  server product-service-backup:3001 backup;
}
```

### Down Servers

Temporarily disable a server:

```nginx
upstream product {
  server product-service:3001;
  server product-service-2:3001 down;  # Temporarily disabled
}
```

## 📝 Code References

- **NGINX Config**: `gateway/nginx.conf`
- **Docker Compose**: `docker-compose.yml`
- **Scalability Docs**: `docs/design/26_scalability-patterns.md`

## 🎯 Interview Talking Points

### Load Balancing Strategy

> "We use NGINX as a load balancer with upstream blocks for each service. By default, we use round-robin for read-heavy services and least-connections for write-heavy operations. When we scale services using Docker Compose, NGINX automatically detects and distributes traffic across all instances. We also configure health checks (max_fails=3, fail_timeout=30s) to automatically remove unhealthy instances from the pool."

### Horizontal Scaling

> "To scale horizontally, we simply run `docker-compose up -d --scale product-service=3` and NGINX automatically load balances across all instances. This gives us high availability and the ability to handle increased load without changing application code."

### Health Checks

> "Each upstream server has health check configuration. If a server fails 3 times within 30 seconds, NGINX marks it as down and stops routing traffic to it. After 30 seconds, it retries the server. This provides automatic failover and recovery."

## ✅ Verification Checklist

- [x] NGINX upstream blocks configured
- [x] Health checks configured (max_fails, fail_timeout)
- [x] Load balancing methods specified (round-robin, least_conn)
- [x] Proxy headers configured
- [x] Timeouts configured
- [ ] Multiple instances tested (scale with docker-compose)
- [ ] Failover tested (stop instance, verify traffic continues)
- [ ] Load distribution verified (check logs)

## 🚀 Next Steps

1. **Test Scaling**: Use `docker-compose up -d --scale` to test load balancing
2. **Monitor**: Use Prometheus/Grafana to monitor request distribution
3. **Optimize**: Adjust load balancing method based on service characteristics
4. **Production**: Consider NGINX Plus for active health checks

---

**Note**: Load balancing is **configured and ready**, but requires multiple service instances to be active. Use Docker Compose scaling to enable it.

