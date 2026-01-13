# System Design Concept — RabbitMQ Message Queues

## How to Test RabbitMQ Message Queues

This guide shows **exactly how to test** RabbitMQ message queue implementation with step-by-step scenarios.

---

## 🧪 Testing Overview

**What we're testing**: Asynchronous message publishing and consumption via RabbitMQ - events published from outbox, consumed by workers.

**Code Locations**:
- Publisher: `workers/outbox-worker/src/index.ts`
- Consumer: `workers/projection-worker/src/index.ts`
- Topology: `libs/messaging/orderTopology.ts`

---

## ✅ Test Scenario 1: Message Publishing

### Backend Testing

**Step 1**: Start services
```bash
docker compose up -d rabbitmq postgres
npm run dev:outbox-worker
```

**Step 2**: Create order (triggers event)
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
```

**Step 3**: Verify message in queue
```bash
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_queues
# Should show messages in order.created queue
```

**Expected**: Message published to RabbitMQ

---

## ✅ Test Scenario 2: Message Consumption

### Backend Testing

**Step 1**: Start consumer
```bash
npm run dev:projection-worker
```

**Step 2**: Create order
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
```

**Step 3**: Verify message consumed
```bash
sleep 2
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_queues
# Queue should be empty (message consumed)
```

**Expected**: Message consumed and processed

---

## ✅ Test Scenario 3: Queue Durability

### Backend Testing

**Step 1**: Create order
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
```

**Step 2**: Restart RabbitMQ
```bash
docker restart interviewconcepts-rabbitmq-1
```

**Step 3**: Verify messages persist
```bash
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_queues
# Messages should still be in queue
```

**Expected**: Messages persist across RabbitMQ restarts

---

## ✅ Test Scenario 4: Exchange and Routing

### Backend Testing

**Step 1**: Check exchange topology
```bash
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_exchanges
# Should show: order-exchange (topic)
```

**Step 2**: Check queue bindings
```bash
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_bindings
# Should show: order-exchange -> order.projection queue
```

**Expected**: Exchange and routing configured correctly

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| RabbitMQ down | Stop RabbitMQ | Messages queued in outbox |
| Consumer down | Stop worker | Messages accumulate in queue |
| Message durability | Restart RabbitMQ | Messages persist |
| Routing key mismatch | Wrong routing key | Message not delivered |

---

## 📊 Verification Checklist

- [ ] Messages published to queue
- [ ] Messages consumed by worker
- [ ] Queue durability works
- [ ] Exchange and routing configured
- [ ] Messages persist across restarts

---

## 🐛 Debugging Tips

### Check Queue Status
```bash
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_queues
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_exchanges
docker exec -it interviewconcepts-rabbitmq-1 rabbitmqctl list_bindings
```

### Monitor Messages
```bash
# Enable management plugin
docker exec -it interviewconcepts-rabbitmq-1 rabbitmq-plugins enable rabbitmq_management
# Access http://localhost:15672 (guest/guest)
```

---

## 📝 Code References

- **Publisher**: `workers/outbox-worker/src/index.ts`
- **Consumer**: `workers/projection-worker/src/index.ts`
- **Topology**: `libs/messaging/orderTopology.ts`

---

**Next**: Test Retry & DLQ (file 12)
