Perfect 👍
Below is a **production-ready `GETTING_STARTED.md`** that you can **drop directly into your repo**.
It explains **how to start everything**, **credentials**, **ports**, **flows**, and **how to verify each system-design concept**.

You can copy-paste this as-is.

---

# 📘 GETTING_STARTED.md

**System Design – Final Merged Project**

This document explains **how to run, configure, and verify** the complete system design reference project.

---

## 🧱 1. Prerequisites

Make sure you have the following installed:

* **Node.js** ≥ 18
* **Docker & Docker Compose**
* **npm** (or pnpm/yarn)
* **Git**

Verify:

```bash
node -v
docker -v
docker compose version
```

---

## 📂 2. Project Structure (High Level)

```
.
├── services/                 # Backend microservices
├── workers/                  # Async workers
├── apps/frontend/            # React frontend
├── gateway/                  # NGINX API Gateway
├── infra/postgres/           # DB schema
├── libs/                     # Shared system design libs
├── docker-compose.yml
└── package.json
```

---

## 🐳 3. Start Infrastructure (REQUIRED FIRST)

Start **PostgreSQL, Redis, RabbitMQ, NGINX Gateway**.

```bash
docker compose up -d
```

### Services & Ports

| Service     | URL / Port               |
| ----------- | ------------------------ |
| PostgreSQL  | `localhost:5432`         |
| Redis       | `localhost:6379`         |
| RabbitMQ    | `localhost:5672`         |
| RabbitMQ UI | `http://localhost:15672` |
| API Gateway | `http://localhost:8081`  |

### RabbitMQ Credentials

```
Username: guest
Password: guest
```

---

## 🗄️ 4. Database Setup

### Connection String

```
postgres://postgres:postgres@localhost:5432/appdb
```

### Create Tables

```bash
psql -h localhost -U postgres -d appdb -f infra/postgres/schema.sql
```

Password: `postgres`

---

## 📦 5. Install Backend Dependencies

```bash
npm install
```

---

## ▶️ 6. Start Backend Services (One by One)

> 💡 **Run these in separate terminals**

### Product Service

```bash
npm run dev:product
```

Port: `3001`

---

### Order Service (Command side)

```bash
npm run dev:order
```

Port: `3002`

---

### Order Query Service (CQRS Read side)

```bash
npm run dev:order-query
```

Port: `3005`

---

### Inventory Service

```bash
npm run dev:inventory
```

Port: `3003`

---

### Payment Service

```bash
npm run dev:payment
```

Port: `3004`

---

### Auth Service (JWT)

```bash
npm run dev:auth
```

Port: `3006`

---

## ⚙️ 7. Start Workers (CRITICAL)

These power **async processing, retries, CQRS, outbox, saga**.

### Event Worker (RabbitMQ consumer)

```bash
npm run dev:worker
```

---

### Outbox Worker (DB → MQ)

```bash
npm run dev:outbox-worker
```

---

### Projection Worker (CQRS)

```bash
npm run dev:projection-worker
```

---

### Replay Worker (Event Sourcing – Optional)

```bash
npm run replay:orders
```

---

## 🌐 8. Start Frontend

The frontend is a React application served via Vite dev server.

### Start Frontend Dev Server

```bash
npm run dev:frontend
```

The frontend will be available at:

```
http://localhost:3000
```

The Vite dev server automatically proxies API requests to the API Gateway at `http://localhost:8081`.

### Frontend Features

* **Product listing** with L1 memory cache
* **Checkout** with idempotency key retry logic
* **Async orders** via RabbitMQ
* **JWT authentication** token minting
* **Timeout simulation** for testing retry behavior

---

## 🌐 9. API Gateway (NGINX)

The gateway runs automatically via Docker.

### Base URL

```
http://localhost:8081
```

> **Note**: The frontend dev server (port 3000) proxies requests to the gateway automatically.

### Routing Summary

| Endpoint         | Routed To             |
| ---------------- | --------------------- |
| `/products`      | Product Service       |
| `/checkout`      | Order Service         |
| `/orders (GET)`  | Order Query Service   |
| `/orders (POST)` | Order Command Service |
| `/inventory/*`   | Inventory Service     |
| `/payments/*`    | Payment Service       |
| `/token`         | Auth Service          |

---

## 🔐 10. Authentication (JWT)

### Get Token

```bash
curl http://localhost:8081/token
```

Response:

```json
{ "token": "JWT_TOKEN_HERE" }
```

### Use Token

```http
Authorization: Bearer <JWT_TOKEN>
```

---

## 🧪 11. Verify System Design Concepts (IMPORTANT)

### ✅ Redis Caching

```bash
GET /products
```

* First hit → DB
* Next hit → Redis

---

### ✅ Idempotency

```bash
POST /checkout
Idempotency-Key: abc-123
```

* Retry same request
* No duplicate order

---

### ✅ RabbitMQ + Retry + DLQ

```json
{ "fail": true }
```

* Retries via `order.retry`
* Ends in `order.dlq`

Check:

```
http://localhost:15672
```

---

### ✅ Saga

* Inventory or payment failure
* Order compensates (rollback)

---

### ✅ Outbox

* Stop RabbitMQ
* Checkout still works
* Events published later

---

### ✅ CQRS

* Write → `/checkout`
* Read → `/orders`
* Eventual consistency visible

---

### ✅ Event Sourcing

```sql
SELECT * FROM event_store;
```

Replay:

```bash
npm run replay:orders
```

---

### ✅ Observability

* Check logs for `traceId`
* Follow same trace across services

---

## 🧠 12. Common Issues & Fixes

### ❌ Gateway not routing

➡ Ensure services are running on correct ports
➡ Restart Docker

```bash
docker compose restart gateway
```

---

### ❌ DB connection failed

➡ Ensure Postgres is running
➡ Check `DATABASE_URL`

---

### ❌ RabbitMQ not consuming

➡ Ensure worker is running
➡ Check queue bindings in UI

---

## 🏁 13. Recommended Startup Order (IMPORTANT)

1️⃣ `docker compose up -d`
2️⃣ DB schema
3️⃣ Backend services
4️⃣ Workers
5️⃣ Frontend
6️⃣ Test via Gateway

---

## 🎯 Final Note (Interview Tip)

> You can now say:
> **“I’ve built and run a full production-style distributed system with caching, idempotency, messaging, sagas, CQRS, event sourcing, observability, and security.”**

That is **extremely strong**.

---

If you want next, I can:

* Create **RUNBOOK.md for interviews**
* Create **POSTMAN collection**
* Create **one-click startup script**
* Create **frontend README**

Just tell me 👍
