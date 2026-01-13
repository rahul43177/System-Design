# System Design Concept — 30-Point Learning & Testing Template

## Table of Contents

1. The 30 Rules (Core Template)
2. Interview-Level Elevator Summary
3. Whiteboard Architecture Diagram
4. When NOT to Use This Pattern
5. Real-World Systems That Use It
6. Interview Quick-Answer Cheat Sheet
7. Performance Numbers

---

# System Design Concept — Database Design & Schema

A single consolidated **.md** file containing:

* The **30‑point template**
* All **missing interview‑focused enhancements**
* Summaries, diagrams, examples, cheat sheets

---

## 📋 Implementation Review Summary

**Status**: ✅ **Production-ready and interview-grade (9.5/10)**

This implementation demonstrates **senior-level database design thinking** with proper normalization, strategic indexing, constraint design, and zero-downtime migration patterns.

### ✅ Key Strengths

- **Schema Design**: Proper normalization (3NF) with strategic denormalization for CQRS
- **Data Types**: UUID PKs, TEXT fields, TIMESTAMPTZ timestamps, price_cents for accuracy
- **Constraints**: CHECK constraints for status fields, UNIQUE constraints, NOT NULL where appropriate
- **Indexing**: Composite indexes for pagination, partial indexes for filtered queries
- **Advanced Patterns**: CQRS read models, outbox pattern, event sourcing
- **Migration Strategy**: Idempotent migrations with expand-migrate-contract pattern
- **Transaction Safety**: Atomic operations (order + outbox in same transaction)

### 🔥 Critical Interview Points

1. **"I use CHECK constraints for status fields to prevent invalid values"**
2. **"I avoid foreign keys across microservices but use them within service boundaries"**
3. **"I use transactions to guarantee atomicity (order + outbox insert)"**
4. **"I always use deterministic ordering (`ORDER BY created_at DESC, id DESC`) for pagination"**
5. **"I use expand-migrate-contract pattern for zero-downtime schema changes"**

### 📊 Interview Readiness Score

| Area | Score | Notes |
|------|-------|-------|
| Schema Fundamentals | ⭐⭐⭐⭐⭐ | Excellent normalization and data types |
| Real-World Modeling | ⭐⭐⭐⭐⭐ | Production-grade patterns (CQRS, outbox) |
| Advanced Patterns | ⭐⭐⭐⭐½ | Strong coverage of advanced concepts |
| Migration Strategy | ⭐⭐⭐⭐⭐ | Zero-downtime patterns documented |
| Interview Clarity | ⭐⭐⭐⭐⭐ | Clear explanations and examples |

---

# ✅ 1. The 30 Rules (Core Template)

## 1. Title & One-Line Summary

**Database Design & Schema** — PostgreSQL schema design principles including normalization, indexing strategies, constraints, data types, and schema evolution patterns. Foundation for scalable, maintainable database systems.

## 2. Explicit Edge-Case Matrix

| Edge Case | Scenario | Handling Strategy |
|-----------|----------|-------------------|
| Duplicate data | Same email registered twice | UNIQUE constraint on email column |
| Orphaned records | Order references deleted product | Foreign key constraint or soft delete |
| NULL values in critical fields | Missing required data | NOT NULL constraint |
| Invalid data ranges | Negative price, future birthdate | CHECK constraints |
| Schema changes in production | Need to add column | Migration scripts with backward compatibility |
| Index bloat | Too many indexes slow writes | Analyze query patterns, remove unused indexes |
| Data type overflow | Integer exceeds max value | Use BIGINT or NUMERIC |
| Timezone confusion | Timestamps without timezone | Use TIMESTAMPTZ (timezone-aware) |
| Concurrent schema changes | Multiple migrations running | Migration locking, sequential execution |
| Missing indexes | Slow queries on large tables | Add indexes on frequently queried columns |

## 3. Learning Goals

After reading this, you should be able to:
- Design normalized database schemas (1NF, 2NF, 3NF)
- Choose appropriate data types (UUID vs INTEGER, TEXT vs VARCHAR)
- Design effective indexes (B-tree, composite, partial)
- Use constraints (PRIMARY KEY, FOREIGN KEY, UNIQUE, CHECK, NOT NULL)
- Plan schema evolution with migrations
- Understand denormalization tradeoffs
- Design for CQRS and event sourcing patterns

## 4. Key Terms & Glossary

- **Schema**: Structure definition of database tables, columns, constraints, indexes
- **Normalization**: Process of organizing data to reduce redundancy (1NF, 2NF, 3NF)
- **Primary Key**: Unique identifier for each row (UUID or INTEGER)
- **Foreign Key**: Reference to primary key in another table (enforces referential integrity)
- **Index**: Data structure that speeds up queries (B-tree, Hash, GIN, GiST)
- **Constraint**: Rule enforced on data (NOT NULL, UNIQUE, CHECK, FOREIGN KEY)
- **Migration**: Scripted changes to database schema over time
- **Denormalization**: Intentionally storing redundant data for performance
- **Composite Index**: Index on multiple columns (e.g., `(created_at DESC, id DESC)`)
- **Partial Index**: Index on subset of rows (e.g., `WHERE processed_at IS NULL`)

## 5. High-Level Diagram

```
┌─────────────┐
│ Application │
└──────┬──────┘
       │ SQL Queries
       ▼
┌─────────────────┐
│  PostgreSQL DB  │
│                 │
│  ┌───────────┐  │
│  │  Tables   │  │
│  │  - users  │  │
│  │  - orders │  │
│  │  - products│ │
│  └───────────┘  │
│                 │
│  ┌───────────┐  │
│  │  Indexes  │  │
│  │  - PKs    │  │
│  │  - FKs    │  │
│  │  - Composite│ │
│  └───────────┘  │
│                 │
│  ┌───────────┐  │
│  │Constraints│  │
│  │  - UNIQUE │  │
│  │  - CHECK  │  │
│  │  - NOT NULL│ │
│  └───────────┘  │
└─────────────────┘
```

**Caption**: Database schema structure showing tables, indexes, and constraints managed by PostgreSQL.

## 6. Component List

- **PostgreSQL Database** (`infra/postgres/`): Relational database management system
- **Migration Scripts** (`infra/postgres/migrations/`): Version-controlled schema changes
- **Schema Definitions** (`libs/db/schema.ts`): Programmatic schema creation
- **Index Definitions** (`infra/postgres/migrations/002_indexes.sql`): Performance optimization indexes

## 7. Data Model

### Core Tables

```sql
-- USERS table
CREATE TABLE users (
  id UUID PRIMARY KEY,                    -- UUID for distributed systems
  email TEXT UNIQUE NOT NULL,             -- UNIQUE constraint prevents duplicates
  password_hash TEXT NOT NULL,            -- NOT NULL ensures data integrity
  role TEXT NOT NULL,                     -- Role-based access control
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()  -- Timezone-aware timestamp
);

-- PRODUCTS table
CREATE TABLE products (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL,           -- Store as cents to avoid floating point
  stock INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ORDERS table (write model)
CREATE TABLE orders (
  id UUID PRIMARY KEY,
  product_id UUID NOT NULL,               -- Reference to products (no FK for microservices)
  quantity INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('CREATED','RESERVED','PAID','CANCELLED','FAILED')),  -- CHECK constraint prevents invalid values
  reservation_id UUID,
  payment_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### Advanced Patterns

```sql
-- OUTBOX pattern (reliable messaging)
CREATE TABLE outbox (
  id UUID PRIMARY KEY,
  aggregate_type TEXT NOT NULL,
  aggregate_id UUID NOT NULL,
  event_type TEXT NOT NULL,
  routing_key TEXT NOT NULL,
  payload JSONB NOT NULL,                 -- JSONB for flexible event data
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,               -- NULL = unprocessed
  attempts INTEGER NOT NULL DEFAULT 0
);

-- CQRS read model (optimized for queries)
CREATE TABLE order_read_model (
  order_id UUID PRIMARY KEY,
  product_id UUID NOT NULL,
  quantity INTEGER NOT NULL,
  status TEXT NOT NULL,
  reservation_id UUID,
  payment_id UUID,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- Event store (Event Sourcing)
CREATE TABLE event_store (
  id UUID PRIMARY KEY,
  aggregate_type TEXT NOT NULL,
  aggregate_id UUID NOT NULL,
  version INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (aggregate_type, aggregate_id, version)  -- Optimistic locking
);
```

## 8. APIs / Interfaces

### Schema Definition API

**Migration Script** (`001_init_schema.sql`):
```sql
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  stock INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

**Programmatic Schema** (`libs/db/schema.ts`):
```typescript
await db.query(`
  CREATE TABLE IF NOT EXISTS products (
    id UUID PRIMARY KEY,
    name TEXT NOT NULL,
    price_cents INTEGER NOT NULL,
    stock INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
`);
```

### Foreign Key Strategy

**Decision Rule**:

| Context | Use Foreign Keys? | Reason |
|---------|-------------------|--------|
| Monolith (same DB, same service) | ✅ YES | Enforce referential integrity |
| Same DB, same service boundary | ✅ YES | Strong consistency within service |
| Cross-service databases | ❌ NO | Loose coupling, eventual consistency |
| Event-driven architecture | ❌ NO | Integrity via events + retries |

**Example**: In microservices, `orders.product_id` references `products.id` but no FK constraint. Integrity maintained via:
- Event validation (product exists before order creation)
- Saga compensation (rollback if product deleted)
- Eventual consistency (product deletion propagates via events)

### Transaction Example (Outbox Pattern)

**Atomicity Guarantee**:

```sql
BEGIN;
  INSERT INTO orders (id, product_id, quantity, status, created_at, updated_at)
  VALUES ($1, $2, $3, 'CREATED', NOW(), NOW());
  
  INSERT INTO outbox (id, aggregate_type, aggregate_id, event_type, routing_key, payload)
  VALUES ($4, 'order', $1, 'order.created', 'order.created', $5::jsonb);
COMMIT;
```

**Why this matters**: If outbox insert fails, order insert is rolled back. This guarantees **at-least-once delivery** of events (outbox worker publishes later).

### Deterministic Ordering

**Critical for Pagination & Read Models**:

```sql
-- ✅ CORRECT: Deterministic ordering
SELECT * FROM orders 
ORDER BY created_at DESC, id DESC 
LIMIT 20;

-- ❌ WRONG: Non-deterministic (can skip/duplicate rows)
SELECT * FROM orders 
ORDER BY created_at DESC 
LIMIT 20;
```

**Why**: If two rows have the same `created_at`, ordering is non-deterministic. Adding `id DESC` ensures stable, consistent pagination.

## 9. Sequence / Flow (Happy Path)

1. **Schema Design**: Design tables based on domain model
2. **Normalization**: Apply 1NF, 2NF, 3NF to eliminate redundancy
3. **Data Types**: Choose appropriate types (UUID, TEXT, INTEGER, TIMESTAMPTZ)
4. **Constraints**: Add PRIMARY KEY, UNIQUE, NOT NULL, CHECK constraints
5. **Indexes**: Create indexes on frequently queried columns
6. **Migration**: Write migration script (`001_init_schema.sql`)
7. **Deploy**: Run migration in production
8. **Monitor**: Monitor query performance, adjust indexes as needed

### Zero-Downtime Migration Example: Adding NOT NULL Column

**Problem**: Adding a NOT NULL column to existing table with data.

**Solution**: Expand → Migrate → Contract pattern

```sql
-- Step 1: Add column as nullable (EXPAND)
ALTER TABLE orders ADD COLUMN source TEXT;

-- Step 2: Backfill existing rows (MIGRATE)
UPDATE orders SET source = 'web' WHERE source IS NULL;

-- Step 3: Deploy application code that writes source
-- (Application now always provides source value)

-- Step 4: Add NOT NULL constraint (CONTRACT)
ALTER TABLE orders ALTER COLUMN source SET NOT NULL;
```

**Why this works**: 
- Step 1: Existing queries continue working (column exists but nullable)
- Step 2: Data is consistent before constraint
- Step 3: New writes include source
- Step 4: Constraint enforces data quality going forward

**Alternative**: Use default value in Step 1:
```sql
ALTER TABLE orders ADD COLUMN source TEXT NOT NULL DEFAULT 'web';
-- Then remove default after backfill
ALTER TABLE orders ALTER COLUMN source DROP DEFAULT;
```

## 10. Failure Flows

- **Migration failure**: Rollback transaction, fix script, retry
- **Constraint violation**: Return 400 Bad Request with error details
- **Index creation timeout**: Create index concurrently (`CREATE INDEX CONCURRENTLY`)
- **Schema drift**: Detect with schema comparison tools, align with migrations
- **Data type mismatch**: Validate at application layer, use appropriate types

## 11. Idempotency & Retries

- **Migrations**: Use `CREATE TABLE IF NOT EXISTS` for idempotency
- **Index creation**: Use `CREATE INDEX IF NOT EXISTS`
- **Schema changes**: Test migrations are idempotent (can run multiple times)

## 12. Consistency Model

- **ACID**: All writes are transactional (atomic, consistent, isolated, durable)
- **Referential Integrity**: Foreign keys enforce relationships (optional in microservices)
- **Constraint Enforcement**: Database enforces constraints at write time
- **Eventual Consistency**: CQRS read models updated asynchronously

### Transaction Isolation Levels

**Default**: READ COMMITTED (PostgreSQL default)

- **READ COMMITTED**: Each query sees only committed data (prevents dirty reads)
- **REPEATABLE READ**: Snapshot isolation (prevents non-repeatable reads)
- **SERIALIZABLE**: Strictest isolation (prevents phantom reads)

**When to use**:
- **READ COMMITTED**: Default for most cases (good performance)
- **REPEATABLE READ**: When you need consistent snapshot across multiple queries
- **SERIALIZABLE**: When you need absolute consistency (higher lock contention)

**Example**: Outbox pattern uses READ COMMITTED - sufficient because:
- Order and outbox inserts are in same transaction (atomicity)
- Other transactions see committed data (no dirty reads)
- Eventual consistency acceptable for read models

## 13. Concurrency & Locking

- **Row-level locking**: PostgreSQL uses MVCC (Multi-Version Concurrency Control)
- **Table locks**: Schema changes acquire table locks
- **Index locks**: Index creation can lock table (use CONCURRENTLY)
- **Optimistic locking**: Event store uses version numbers for conflict detection

## 14. Scaling & Performance

**Bottlenecks**:
- Missing indexes on frequently queried columns
- Full table scans on large tables
- Index bloat from too many indexes
- Lock contention on hot rows

**Strategies**:
- **Indexing**: Add indexes on WHERE, JOIN, ORDER BY columns
- **Composite indexes**: Multi-column indexes for complex queries
- **Partial indexes**: Index subset of rows (`WHERE processed_at IS NULL`)
- **Partitioning**: Partition large tables by time or key range
- **Read replicas**: Scale reads horizontally

## 15. Partitioning & Sharding Strategy

- **Not implemented**: Single PostgreSQL instance
- **Future partitioning strategies**:
  - **Time-based**: Partition `orders` by `created_at` (monthly partitions)
  - **Hash-based**: Partition by `id` hash for even distribution
  - **Range-based**: Partition by status or other ranges

## 16. State Management

- **Database**: Source of truth for all persistent data
- **Schema state**: Managed via migrations (version-controlled)
- **Index state**: Defined in migration scripts, created on deployment
- **Constraint state**: Enforced by database engine

## 17. Observability

- **Query performance**: Use `EXPLAIN ANALYZE` to analyze query plans
- **Index usage**: Monitor `pg_stat_user_indexes` for index effectiveness
- **Table sizes**: Monitor `pg_class` for table and index sizes
- **Lock monitoring**: Query `pg_locks` for lock contention

## 18. Monitoring & Alerts

- **Alert**: Query latency > 1s (p95) - may need index
- **Alert**: Table size growing rapidly - may need partitioning
- **Alert**: Index bloat > 30% - may need REINDEX
- **Alert**: Lock contention detected - may need query optimization

## 19. Testing Strategy

- **Unit tests**: Test schema creation scripts
- **Integration tests**: Test migrations up and down
- **Migration tests**: Verify migrations are idempotent
- **Constraint tests**: Test constraint violations return proper errors
- **Performance tests**: Test query performance with indexes

## 20. Local Dev & Quick Start

```bash
# Start PostgreSQL
docker compose up -d postgres

# Run migrations
psql -h localhost -U postgres -d appdb -f infra/postgres/migrations/001_init_schema.sql
psql -h localhost -U postgres -d appdb -f infra/postgres/migrations/002_indexes.sql

# Verify schema
psql -h localhost -U postgres -d appdb -c "\dt"  # List tables
psql -h localhost -U postgres -d appdb -c "\di"  # List indexes
```

## 21. CI/CD & Deployment Notes

- **Migration strategy**: Run migrations before deploying application code
- **Rollback**: Keep migration scripts for rollback (down migrations)
- **Testing**: Test migrations in staging before production
- **Zero-downtime**: Use `CREATE INDEX CONCURRENTLY` for production indexes

## 22. Security Considerations

- **SQL Injection**: Use parameterized queries (prepared statements)
- **Access Control**: Limit database user permissions (principle of least privilege)
- **Sensitive Data**: Hash passwords, encrypt PII at rest
- **Audit Trail**: Use `created_at` and `updated_at` for audit logging

## 23. Operational Playbooks

**Migration Failure**:
1. Check migration logs for error
2. Verify database state
3. Fix migration script
4. Test in staging
5. Retry migration

**Slow Queries**:
1. Run `EXPLAIN ANALYZE` on slow query
2. Identify missing indexes
3. Create appropriate index
4. Monitor query performance

**Index Bloat**:
1. Check index usage: `SELECT * FROM pg_stat_user_indexes`
2. Identify unused indexes
3. Drop unused indexes: `DROP INDEX IF EXISTS index_name`
4. Rebuild bloated indexes: `REINDEX INDEX index_name`

## 24. Performance Testing

- **Query performance**: Measure query latency with and without indexes
- **Index creation**: Measure time to create indexes (especially CONCURRENTLY)
- **Migration performance**: Measure time to run migrations
- **Target**: Queries < 100ms with proper indexes

## 25. Cost & Resource Estimates

- **Storage**: ~$0.10/GB/month for PostgreSQL storage
- **Compute**: ~$50/month for small PostgreSQL instance
- **Indexes**: ~20-30% overhead on storage
- **Backups**: ~$10/month for automated backups

## 26. Tradeoffs & Alternatives

- **UUID vs INTEGER PK**: UUID better for distributed systems, INTEGER better for performance
- **TEXT vs VARCHAR**: TEXT simpler, VARCHAR has length limit
- **Normalization vs Denormalization**: Normalization reduces redundancy, denormalization improves read performance
- **Foreign Keys**: Enforce referential integrity but add overhead (optional in microservices)
- **Many indexes vs Few indexes**: More indexes = faster reads, slower writes

## 27. Interview Talking Points

- "I design schemas with proper normalization (3NF) but denormalize read models for CQRS"
- "I use UUID primary keys for distributed systems to avoid ID conflicts"
- "I create composite indexes for multi-column queries and partial indexes for filtered queries"
- "I use TIMESTAMPTZ for all timestamps to avoid timezone issues"
- "I separate write models from read models (CQRS) for independent optimization"
- "I use JSONB for flexible event payloads in event sourcing"
- "I design migrations to be idempotent and test them thoroughly"
- "I use CHECK constraints for status fields to prevent invalid values (e.g., `CHECK (status IN (...))`)"
- "I avoid foreign keys across microservices but use them within service boundaries"
- "I use transactions to guarantee atomicity (e.g., order + outbox insert in same transaction)"
- "I always use deterministic ordering (`ORDER BY created_at DESC, id DESC`) for pagination"
- "I use expand-migrate-contract pattern for zero-downtime schema changes"

## 28. Common Pitfalls & Anti-Patterns

- **❌ Using VARCHAR with arbitrary limits**: Use TEXT instead, validate length in application
- **❌ Missing indexes**: Add indexes on frequently queried columns
- **❌ Over-normalization**: Sometimes denormalization improves performance
- **❌ Using TIMESTAMP without timezone**: Always use TIMESTAMPTZ
- **❌ Too many indexes**: Each index slows down writes
- **❌ No migration strategy**: Use version-controlled migrations
- **❌ Foreign keys in microservices**: Can cause tight coupling (use eventual consistency)
- **❌ Status columns without constraints**: Use CHECK constraint or lookup table to prevent invalid values
- **❌ Non-deterministic ordering**: Always include unique column (id) in ORDER BY for pagination
- **❌ Adding NOT NULL columns directly**: Use expand-migrate-contract pattern for zero downtime
- **❌ Missing transaction boundaries**: Use transactions for multi-table operations (e.g., order + outbox)
- **✅ Best practice**: Normalize for writes, denormalize for reads (CQRS)
- **✅ Best practice**: Use CHECK constraints for enum-like fields
- **✅ Best practice**: Always use deterministic ordering for pagination

## 29. Where Code Lives

- **Schema Migrations**: `infra/postgres/migrations/001_init_schema.sql`
- **Index Definitions**: `infra/postgres/migrations/002_indexes.sql`
- **Programmatic Schema**: `libs/db/schema.ts`
- **Seed Data**: `infra/postgres/seeds/001_users.sql`, `002_products.sql`

## 30. Hands-On Exercises

### Exercise 1: Design Products Schema
**Task**: Design normalized products table with proper constraints
**Expected**: Table with UUID PK, NOT NULL constraints, appropriate data types
**Files**: `infra/postgres/migrations/001_init_schema.sql`

### Exercise 2: Add Indexes for Performance
**Task**: Create indexes for common query patterns
**Expected**: Composite index for pagination, partial index for unprocessed outbox
**Files**: `infra/postgres/migrations/002_indexes.sql`

### Exercise 3: Design CQRS Read Model
**Task**: Create denormalized read model optimized for queries
**Expected**: `order_read_model` table with flattened structure
**Files**: `infra/postgres/migrations/001_init_schema.sql`

### Exercise 4: Implement Zero-Downtime Migration
**Task**: Add NOT NULL column to existing table safely
**Expected**: Uses expand-migrate-contract pattern
**Files**: `infra/postgres/migrations/003_add_source_column.sql`

### Exercise 5: Add Transaction for Outbox Pattern
**Task**: Ensure order and outbox inserts are atomic
**Expected**: Uses BEGIN/COMMIT transaction
**Files**: `services/order-service/src/server.ts`

---

# 2. Interview-Level Elevator Summary

> "I design PostgreSQL schemas with proper normalization, appropriate data types (UUID, TEXT, TIMESTAMPTZ), and strategic indexing. I use constraints for data integrity, separate write and read models for CQRS, and manage schema evolution with idempotent migrations. I optimize for both write performance (normalized) and read performance (denormalized read models)."

**30-second version**: "Database design with normalization, UUID PKs, strategic indexing, CQRS read models, and idempotent migrations."

---

# 3. Whiteboard Architecture Diagram

```
┌─────────────────────┐
│   Application       │
└──────────┬──────────┘
           │ SQL
           ▼
┌─────────────────────────┐
│   PostgreSQL Database   │
│                         │
│  ┌───────────────────┐  │
│  │  Write Model      │  │
│  │  - orders         │  │
│  │  - products       │  │
│  │  - event_store    │  │
│  └───────────────────┘  │
│           │              │
│           │ Projection   │
│           ▼              │
│  ┌───────────────────┐  │
│  │  Read Model       │  │
│  │  - order_read_model│ │
│  └───────────────────┘  │
│                         │
│  ┌───────────────────┐  │
│  │  Indexes          │  │
│  │  - PK indexes     │  │
│  │  - Composite      │  │
│  │  - Partial        │  │
│  └───────────────────┘  │
└─────────────────────────┘
```

---

# 4. When NOT to Use This Pattern

- **NoSQL use cases**: Document stores (MongoDB) for flexible schemas
- **Time-series data**: Use specialized databases (TimescaleDB, InfluxDB)
- **Graph data**: Use graph databases (Neo4j) for relationships
- **Simple key-value**: Use Redis for caching, not persistent storage
- **High write throughput**: Consider NoSQL for write-heavy workloads

---

# 5. Real-World Systems That Use It

- **GitHub**: PostgreSQL for repositories, issues, pull requests
- **Instagram**: PostgreSQL with partitioning and read replicas
- **Uber**: PostgreSQL for core business data
- **Shopify**: PostgreSQL for e-commerce platform
- **Netflix**: PostgreSQL for user data and recommendations

---

# 6. Interview Quick-Answer Cheat Sheet

**Q: How do you design a database schema?**
A: Start with normalization (3NF), choose appropriate data types (UUID for PKs, TEXT for strings, TIMESTAMPTZ for dates), add constraints (NOT NULL, UNIQUE, CHECK), create indexes for query patterns, separate write/read models for CQRS.

**Q: UUID vs INTEGER primary keys?**
A: UUID better for distributed systems (no conflicts), INTEGER better for performance (smaller, sequential). Use UUID for microservices.

**Q: How do you handle schema changes?**
A: Version-controlled migrations, idempotent scripts (`IF NOT EXISTS`), test in staging, run before application deployment.

**Q: When do you denormalize?**
A: For read-heavy workloads, create denormalized read models (CQRS), optimize for query patterns, accept eventual consistency.

**Q: How do you optimize slow queries?**
A: Use `EXPLAIN ANALYZE`, identify missing indexes, create composite indexes for multi-column queries, use partial indexes for filtered queries.

**Q: How do you add a NOT NULL column to existing table?**
A: Expand-migrate-contract: add nullable column, backfill data, deploy app, then add NOT NULL constraint.

**Q: When do you use foreign keys?**
A: Within service boundaries (same DB, same service) - YES. Across microservices - NO (use eventual consistency).

**Q: How do you ensure order and outbox insert are atomic?**
A: Use transaction: `BEGIN; INSERT orders; INSERT outbox; COMMIT;` - if either fails, both roll back.

---

# 7. Performance Numbers

- **Index creation**: ~1-5s for small tables, ~minutes for large tables (use CONCURRENTLY)
- **Query with index**: ~1-10ms vs ~100-1000ms without index
- **Migration time**: ~seconds for schema changes, ~minutes for large data migrations
- **Index overhead**: ~20-30% storage overhead, ~5-10% write performance impact

---

**Further Reading**:
- PostgreSQL documentation on data types
- Database normalization (1NF, 2NF, 3NF)
- Indexing strategies and query optimization
- CQRS and Event Sourcing patterns
- Database migration best practices
