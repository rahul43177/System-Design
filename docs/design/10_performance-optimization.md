# System Design Concept — Performance Optimization

## How to Test Performance Optimization

This guide shows **exactly how to test** performance optimizations including caching, indexing, and query optimization.

---

## 🧪 Testing Overview

**What we're testing**: Performance improvements from caching, database indexing, and query optimization.

**Code Locations**:
- Caching: `libs/redis/cache.ts`
- Indexing: `infra/postgres/migrations/002_indexes.sql`
- Queries: `services/product-service/src/server.ts`

---

## ✅ Test Scenario 1: Cache Performance

### Backend Testing

**Step 1**: Measure without cache
```bash
docker stop interviewconcepts-redis-1
time curl http://localhost:8081/products
# Note: Response time ~50-100ms
```

**Step 2**: Measure with cache
```bash
docker start interviewconcepts-redis-1
curl http://localhost:8081/products  # Populate cache
time curl http://localhost:8081/products
# Note: Response time ~5-10ms (10x faster)
```

**Expected**: Cache provides 10x performance improvement

---

## ✅ Test Scenario 2: Index Performance

### Backend Testing

**Step 1**: Query without index (if index dropped)
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> EXPLAIN ANALYZE SELECT * FROM products ORDER BY created_at DESC, id DESC LIMIT 20;
# Check: Sequential scan vs Index scan
```

**Step 2**: Query with index
```bash
> EXPLAIN ANALYZE SELECT * FROM products ORDER BY created_at DESC, id DESC LIMIT 20;
# Should show: Index Scan using idx_products_created_at_id
```

**Expected**: Index scan faster than sequential scan

---

## ✅ Test Scenario 3: Pagination Performance

### Backend Testing

**Step 1**: Test offset pagination (deep page)
```bash
time curl "http://localhost:8081/products?page=100&limit=20"
# Note: Slower on deep pages
```

**Step 2**: Test cursor pagination
```bash
time curl "http://localhost:8081/products?cursor=2024-01-01T10:00:00Z|uuid&limit=20"
# Note: Consistent performance
```

**Expected**: Cursor pagination faster for deep pages

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Cache hit | Second request | 10x faster |
| Cache miss | First request | Falls back to DB |
| Deep pagination | Page 1000 | Cursor faster than offset |
| Index usage | EXPLAIN ANALYZE | Uses index |

---

## 📊 Verification Checklist

- [ ] Cache improves performance (10x)
- [ ] Indexes used in queries
- [ ] Cursor pagination faster
- [ ] Query optimization effective

---

## 📝 Code References

- **Caching**: `libs/redis/cache.ts`
- **Indexes**: `infra/postgres/migrations/002_indexes.sql`
- **Queries**: `services/product-service/src/server.ts`

---

**Next**: Test other concepts
