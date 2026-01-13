# System Design Concept — Database Migrations

## How to Test Database Migrations

This guide shows **exactly how to test** database migrations, zero-downtime deployments, and migration rollback.

---

## 🧪 Testing Overview

**What we're testing**: Database schema migrations, idempotent migrations, and zero-downtime migration strategies.

**Code Locations**:
- Migrations: `infra/postgres/migrations/*.sql`

---

## ✅ Test Scenario 1: Run Migrations

### Backend Testing

**Step 1**: Run migrations
```bash
docker compose run --rm db-migrate
# Runs: 001_init_schema.sql, 002_indexes.sql
```

**Step 2**: Verify schema created
```bash
docker exec -it interviewconcepts-postgres-1 psql -U postgres -d appdb
> \dt
# Should show: users, products, orders, outbox, event_store, order_read_model
```

**Expected**: Schema created successfully

---

## ✅ Test Scenario 2: Idempotent Migrations

### Backend Testing

**Step 1**: Run migrations twice
```bash
docker compose run --rm db-migrate
docker compose run --rm db-migrate
# Should not fail (idempotent)
```

**Step 2**: Verify no errors
```bash
# Check migration logs - no errors
```

**Expected**: Migrations are idempotent

---

## ✅ Test Scenario 3: Zero-Downtime Migration (Add Column)

### Backend Testing

**Step 1**: Add nullable column (EXPAND)
```sql
ALTER TABLE orders ADD COLUMN source TEXT;
```

**Step 2**: Backfill data (MIGRATE)
```sql
UPDATE orders SET source = 'web' WHERE source IS NULL;
```

**Step 3**: Add NOT NULL constraint (CONTRACT)
```sql
ALTER TABLE orders ALTER COLUMN source SET NOT NULL;
```

**Expected**: Migration without downtime

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Migration idempotency | Run twice | No errors |
| Zero-downtime | Add column | No service interruption |
| Rollback | Revert migration | Schema restored |

---

## 📊 Verification Checklist

- [ ] Migrations run successfully
- [ ] Migrations are idempotent
- [ ] Zero-downtime migrations work
- [ ] Schema changes applied

---

## 📝 Code References

- **Migrations**: `infra/postgres/migrations/*.sql`

---

**Next**: Test Deployment (file 25)
