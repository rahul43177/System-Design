Perfect 👍
**Option 1 = System Design Interview Runbook**
This is the **final, interview-ready artifact** that ties **questions → concepts → code paths → trade-offs**.

Below is a **production-grade System Design Interview Runbook** based on the repo you built.

---

# 📘 SYSTEM DESIGN INTERVIEW RUNBOOK

*(React + Node.js + PostgreSQL – Production Reference)*

Use this **during preparation** and **mentally during interviews**.

---

## 🧱 0. SYSTEM OVERVIEW (OPENING STATEMENT)

> “I built a production-grade e-commerce system using React, Node.js, and PostgreSQL.
> The system evolved layer by layer to address real-world problems like performance, correctness, reliability, and scalability using Redis, RabbitMQ, Saga, CQRS, and Event Sourcing.”

This sets **senior/staff tone immediately**.

---

## 1️⃣ CRUD, Pagination & Bulk Data

### Interview Question

> How do you design basic CRUD for large datasets?

### Concepts

* Pagination
* Bulk inserts
* DB constraints
* Indexing

### Where in Repo

```
services/product-service
infra/postgres/schema.sql
```

### Why Used

* Offset/limit prevents memory overload
* Bulk insert avoids N round-trips

### Alternatives

* Cursor pagination
* Streaming reads

### Why Rejected (initially)

* Cursor pagination adds complexity early

### Failure Modes

* Offset pagination slows at large offsets

### Scaling Limit

* ~10M rows → migrate to cursor + read replicas

---

## 2️⃣ Redis Caching (Read Scalability)

### Interview Question

> How do you reduce DB load for read-heavy APIs?

### Concepts

* Cache-aside
* TTL
* Cache invalidation
* Frontend L1 cache

### Where

```
libs/redis/cache.ts
services/product-service
apps/frontend/api
```

### Why Used

* DB is bottleneck
* Redis is faster & cheaper

### Alternatives

* Write-through cache
* DB read replicas

### Why Rejected

* Write-through complicates consistency

### Failure Modes

* Redis down → fallback to DB
* Stale cache → invalidation bug

### Scaling Limit

* Redis memory bound → sharding later

---

## 3️⃣ Idempotency (Write Correctness)

### Interview Question

> How do you prevent duplicate orders?

### Concepts

* Idempotency-Key
* Redis-backed response cache
* Frontend retry-safe logic

### Where

```
libs/idempotency
services/order-service
apps/frontend/api/orders.ts
```

### Why Used

* Network retries
* Double-clicks
* Mobile instability

### Alternatives

* DB unique constraints
* Client-only prevention

### Why Rejected

* DB-only is too late
* Client-only is unsafe

### Failure Modes

* Redis eviction → rare duplicate
* Missing key → non-idempotent

### Scaling Limit

* Redis TTL tuning required

---

## 4️⃣ Async Processing & Messaging

### Interview Question

> Why use RabbitMQ instead of synchronous calls?

### Concepts

* Event-driven architecture
* Loose coupling
* Backpressure

### Where

```
libs/messaging
services/order-service
workers/event-worker
```

### Why Used

* API responsiveness
* Failure isolation

### Alternatives

* Kafka
* HTTP callbacks

### Why Rejected

* Kafka overkill initially
* HTTP retries fragile

### Failure Modes

* Worker crash → redelivery
* Message loss → prevented via persistence

### Scaling Limit

* Single queue → shard by routing key

---

## 5️⃣ Retry & Dead Letter Queue (DLQ)

### Interview Question

> How do you handle transient vs permanent failures?

### Concepts

* Retry queue with TTL
* Retry count
* Poison message isolation

### Where

```
libs/messaging/setup.ts
workers/event-worker
```

### Why Used

* Avoid blocking main queue
* Prevent infinite retries

### Alternatives

* App-level retries
* Cron retries

### Why Rejected

* App retries block threads
* Cron retries are delayed

### Failure Modes

* Retry storm → capped retries

### Scaling Limit

* DLQ inspection needs tooling

---

## 6️⃣ Saga Pattern (Distributed Transactions)

### Interview Question

> How do you manage transactions across services?

### Concepts

* Saga orchestration
* Compensation logic
* No 2PC

### Where

```
libs/saga
services/order-service
```

### Why Used

* Distributed consistency
* Avoids locking systems

### Alternatives

* Two-phase commit

### Why Rejected

* 2PC is slow & fragile

### Failure Modes

* Compensation failure → manual recovery

### Scaling Limit

* Complex sagas need state machines

---

## 7️⃣ Outbox Pattern (DB–MQ Consistency)

### Interview Question

> How do you ensure DB write and event publish are atomic?

### Concepts

* Outbox table
* Separate publisher worker

### Where

```
libs/outbox
workers/outbox-worker
infra/postgres/schema.sql
```

### Why Used

* Prevent lost events
* Safe when MQ is down

### Alternatives

* Publish inside transaction

### Why Rejected

* MQ cannot participate in DB transaction

### Failure Modes

* Outbox backlog → worker scaling

### Scaling Limit

* Partition outbox by aggregate

---

## 8️⃣ CQRS (Read/Write Separation)

### Interview Question

> How do you scale reads independently of writes?

### Concepts

* Command service
* Query service
* Read projections

### Where

```
services/order-service
services/order-query-service
libs/cqrs
```

### Why Used

* Read-heavy systems
* Optimized queries

### Alternatives

* Single DB schema

### Why Rejected

* Write locks affect reads

### Failure Modes

* Eventual consistency lag

### Scaling Limit

* Projection lag under load

---

## 9️⃣ Event Sourcing (Selective)

### Interview Question

> Why and when would you use Event Sourcing?

### Concepts

* Append-only event store
* Aggregate reconstruction
* Replay

### Where

```
libs/event-sourcing
workers/replay-worker
```

### Why Used

* Audit trail
* Debugging
* Recovery

### Alternatives

* Snapshot-only DB

### Why Rejected

* No history, no replay

### Failure Modes

* Large event streams → snapshots needed

### Scaling Limit

* High-volume aggregates need compaction

---

## 🔟 Observability (Production Survival)

### Interview Question

> How do you debug production issues?

### Concepts

* Structured logging
* Trace IDs
* Metrics

### Where

```
libs/logger
libs/tracing
libs/metrics
```

### Why Used

* Root-cause analysis
* Latency tracking

### Alternatives

* Console logs

### Why Rejected

* Not searchable or correlated

### Failure Modes

* Missing trace propagation

### Scaling Limit

* Need log aggregation (ELK)

---

## 🔐 Security (Baseline)

### Interview Question

> How do you secure APIs?

### Concepts

* JWT authentication
* Middleware-based auth

### Where

```
libs/security/jwt.ts
```

### Why Used

* Stateless
* Scalable

### Alternatives

* Session-based auth

### Why Rejected

* Hard to scale horizontally

### Failure Modes

* Token leakage → rotation needed

### Scaling Limit

* RBAC needed for enterprise

---

## 🏁 FINAL INTERVIEW CLOSER (VERY IMPORTANT)

> “I designed and implemented these patterns incrementally, based on real bottlenecks—starting with CRUD, then caching, correctness, async reliability, consistency, and finally observability and security.”

This shows **engineering maturity**, not memorization.

---

## ✅ What You Have Achieved

You now possess:

* A **real production reference system**
* A **complete interview runbook**
* The ability to **defend every design decision**

This is **far beyond normal interview prep**.

---

### If you want next:

* 📊 Architecture diagrams
* 🧪 Chaos testing scenarios
* 🗓 30-day interview practice plan

Just say the word.
