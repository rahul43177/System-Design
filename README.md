# System Design – Production Reference Repository

Tech Stack:
- React.js (TypeScript)
- Node.js (TypeScript)
- PostgreSQL
- Redis
- RabbitMQ
- NGINX

This repository merges **Layer 1–4** into a single production-style system.
You can enable/disable concepts incrementally while keeping one architecture.

## Redis caching (implemented)

This repo implements **cache-aside + TTL + explicit invalidation on writes** for the Product read path.

- **Backend L2 cache (Redis)**: `libs/redis/cache.ts` (`cacheAside`, `invalidate`)
- **Frontend L1 cache (memory)**: `apps/frontend/src/App.tsx` (dedupes repeated loads per page session)

## Idempotency (implemented)

This repo implements **Redis-backed idempotency** for write paths:

- Client sends **`Idempotency-Key`** header (frontend generates and reuses it across retries)
- Backend middleware stores **the full response** (status + body) in Redis with TTL
- Duplicate requests with the same key return the **same response**

Backend: `libs/idempotency/middleware.ts`  
Example protected endpoint: `POST /checkout` in `services/order-service/src/server.ts`

### Run + test quickly

1) Start infra:

```bash
docker-compose up
```

2) Run the Product service (port matches the NGINX gateway `/products` upstream):

```bash
npm install
npm run dev:product
```

3) Run the Order service (port matches the NGINX gateway `/checkout` upstream):

```bash
npm run dev:order
```

3) Create products (this is your “write path” that triggers invalidation):

```bash
curl -X POST http://localhost:3001/products \
  -H 'content-type: application/json' \
  -d '{"name":"Keyboard","priceCents":4999}'
```

4) Read products twice:

- First `GET /products`: cache miss → loader (“DB”) hit
- Second `GET /products`: cache hit → Redis

```bash
curl http://localhost:3001/products
curl http://localhost:3001/products
```

5) Kill Redis (graceful fallback still works):

```bash
docker stop interviewconcepts-redis-1
```

### Practical idempotency tests

#### Test 1: Double-click / duplicate request

Send the same checkout twice with the same idempotency key:

```bash
KEY="$(uuidgen)"
curl -X POST http://localhost:3002/checkout \
  -H "content-type: application/json" \
  -H "Idempotency-Key: $KEY" \
  -d '{"productId":"p1","quantity":1}'

curl -X POST http://localhost:3002/checkout \
  -H "content-type: application/json" \
  -H "Idempotency-Key: $KEY" \
  -d '{"productId":"p1","quantity":1}'
```

Then verify only one order exists:

```bash
curl http://localhost:3002/orders
```

#### Test 2: Network failure + retry

In the UI, toggle **“Simulate one network timeout on next checkout”**, then click **Buy**.
The frontend retries with the **same** `Idempotency-Key`, so you still get only one order.

#### Test 3: Refresh mid-request

Click **Buy**, immediately refresh, then click **Buy** again.
Because the key is persisted in `localStorage`, the retry uses the same key and returns the same response.

#### Known edge behavior

- If **Redis evicts** the `idem:<key>` entry before the retry arrives, a duplicate is possible (source-of-truth DB constraints are still recommended).

## RabbitMQ retry queues + DLQ (implemented)

### Topology

- **Exchange**: `order.exchange` (direct, durable)
- **Queues**:
  - `order.main` (durable) ← routing `order.created`
  - `order.retry` (durable, TTL 5s, dead-letters back to `order.exchange` with `order.created`)
  - `order.dlq` (durable, poison messages)

### Retry rules (worker)

- Manual ACK
- Header `x-retries` tracked on the message
- `x-retries < 3` ⇒ send to `order.retry`
- `x-retries >= 3` ⇒ send to `order.dlq`

### Test scenarios

1) **Normal async flow**

```bash
curl -X POST http://localhost:3002/orders \
  -H 'content-type: application/json' \
  -d '{"productId":"p1","quantity":1}'
```

Then wait a moment and check processed orders:

```bash
curl http://localhost:3002/orders
```

2) **Retry + DLQ**

```bash
curl -X POST http://localhost:3002/orders \
  -H 'content-type: application/json' \
  -d '{"productId":"p1","quantity":1,"fail":true}'
```

This will retry and then land in `order.dlq`. Inspect in RabbitMQ UI at `localhost:15672` (default creds: `guest` / `guest`).

3) **Transient failure (fail N times then succeed)**

```bash
curl -X POST http://localhost:3002/orders \
  -H 'content-type: application/json' \
  -d '{"productId":"p1","quantity":1,"failTimes":2}'
```

4) **Worker crash**

- Stop the worker process
- Publish orders
- Restart worker → messages resume processing

## Outbox pattern (implemented)

### Why

This solves: **“How do I keep DB writes and message publishing consistent?”**

### What happens on `POST /orders`

- Insert into `orders`
- Insert into `outbox`
- **Same DB transaction**
- **No RabbitMQ publish in the request**

### Outbox publisher worker

`workers/outbox-worker`:

- Polls `outbox` rows where `processed_at IS NULL`
- Publishes to RabbitMQ
- Marks `processed_at = NOW()` on success
- Safe when RabbitMQ is down (events stay buffered in DB)

## Saga orchestration (implemented)

Endpoint: `POST /checkout-saga`

Steps:

- Create order (PENDING)
- Reserve inventory (`inventory-service`)
- Charge payment (`payment-service`)
- Confirm order (CONFIRMED) + write outbox event `order.confirmed`

On failure:

- Refund payment (if charged)
- Release inventory (if reserved)
- Mark order FAILED + write outbox event `order.failed`

### Saga test scenarios

1) **RabbitMQ down**

- Stop RabbitMQ
- `POST /orders` still succeeds (DB + outbox)
- Start RabbitMQ + run outbox worker → events publish later

2) **Downstream failure**

```bash
curl -X POST http://localhost:3002/checkout-saga \
  -H 'content-type: application/json' \
  -d '{"productId":"p1","quantity":1,"amountCents":5000,"failPayment":true}'
```

Then `GET /orders` shows status `FAILED`.

## CQRS + Read Models (implemented)

### Write side (Commands)

Service: `order-service`

- `POST /orders` writes to:
  - `orders` (write model)
  - `outbox` (domain event)
  - **same DB transaction**

### Read side (Queries)

Service: `order-query-service`

- `GET /orders` reads from:
  - `order_read_model`

### Projection worker

Worker: `projection-worker`

- Consumes order events from RabbitMQ
- Applies them via reusable projection logic:
  - `libs/cqrs/applyProjection.ts`
- Idempotent updates via `projection_processed_events` (safe reprocessing + duplicate delivery)

### What you should observe (eventual consistency)

- `POST /orders` returns immediately
- `GET /orders` (query service) shows the order **after** the projection runs
- Stop the projection worker → read model lags
- Restart it → catches up

## Selective Event Sourcing (implemented)

We event-source **orders** (selective, not everything).

### Append-only audit trail

Table: `event_store`

- immutable, append-only
- ordered by `version` per aggregate
- full lifecycle history for debugging/audit/compliance

### Aggregate reconstruction

Function: `rebuildOrder(events)` in `libs/eventSourcing/orderAggregate.ts`

State is derived from events (deterministic replay).

### Command handling with versioning

On writes:

- load current version (expectedVersion)
- append event with `version = expectedVersion + 1`
- unique constraint enforces optimistic locking

### Replay (read model resurrection)

Worker: `workers/replay-worker`

Rebuilds `order_read_model` from `event_store`:

```bash
npm run replay:orders
```

### Audit endpoint

```bash
curl http://localhost:3002/orders/<orderId>/events
```

## Observability + Security baseline (implemented)

### Structured logging (JSON)

All services now emit one **JSON log line per request**, correlated by `traceId`:

- logs are JSON (aggregation-friendly)
- include `{ service, traceId, method, path, status, durationMs }`

### Distributed tracing (lightweight, correct)

- Incoming `x-trace-id` is respected
- If missing, one is generated
- Every response includes `x-trace-id`
- Saga downstream calls propagate `x-trace-id` to inventory/payment

### Metrics

Each service exposes:

- `GET /metrics` (simple counters; hook point for Prometheus later)

### JWT authentication

Auth service mints JWTs:

- `POST /token` with `{ "userId": "demo-user" }` → `{ token }`

Write endpoints require:

- `Authorization: Bearer <token>`

#### Scenario 1 — Unauthorized (expect 401)

```bash
curl -i -X POST http://localhost:3002/orders \
  -H 'content-type: application/json' \
  -d '{"productId":"p1","quantity":1}'
```

#### Scenario 2 — Authorized request (expect 202)

```bash
TOKEN=$(curl -s -X POST http://localhost:3006/token -H 'content-type: application/json' -d '{"userId":"demo-user"}' | python -c "import sys, json; print(json.load(sys.stdin)['token'])")

curl -i -X POST http://localhost:3002/orders \
  -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' \
  -d '{"productId":"p1","quantity":1}'
```

#### Scenario 3 — Debug with traceId

- Grab `x-trace-id` from the response headers
- Search logs by that `traceId` across services

## Docker compose (fully dockerized)

Start everything:

```bash
docker compose up --build
```

### .env overrides (optional)

`docker compose` will auto-load a `.env` file at the repo root if present.
An example is provided at `infra/env.example` (copy it to `.env` to override defaults).
