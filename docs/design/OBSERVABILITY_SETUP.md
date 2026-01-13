# Observability Setup Guide

This guide explains how to use Prometheus, Jaeger, and Grafana for monitoring and tracing in the system.

## 🚀 Quick Start

### 1. Start Services

```bash
docker-compose up -d
```

This will start:
- **Prometheus** on `http://localhost:9090`
- **Jaeger UI** on `http://localhost:16686`
- **Grafana** on `http://localhost:3007` (admin/admin)

### 2. Access Dashboards

- **Prometheus**: http://localhost:9090
- **Jaeger UI**: http://localhost:16686
- **Grafana**: http://localhost:3007

## 📊 Prometheus Metrics

### Available Metrics

All services expose metrics at `/metrics` endpoint:

- `http_requests_total{service, method}` - Total HTTP requests
- `http_responses_total{service, status}` - HTTP responses by status
- `http_request_duration_seconds{service, method, status}` - Request duration histogram
  - `_sum` - Sum of durations
  - `_count` - Number of requests
  - `_p50`, `_p95`, `_p99` - Percentiles

### Example Queries

```promql
# Requests per second by service
sum(rate(http_requests_total[5m])) by (service)

# P95 latency by service
histogram_quantile(0.95, sum(rate(http_request_duration_seconds_bucket[5m])) by (le, service))

# Error rate (5xx)
sum(rate(http_responses_total{status=~"5.."}[5m])) by (service)
```

### Scraping Configuration

Prometheus automatically scrapes all services every 15 seconds. Configuration is in `infra/prometheus/prometheus.yml`.

## 🔍 Jaeger Distributed Tracing

### How It Works

1. **Trace ID Propagation**: Each request gets a trace ID via `x-trace-id` header
2. **Span Creation**: Automatic spans for HTTP requests and inter-service calls
3. **Visualization**: View traces in Jaeger UI

### Using Traces

Traces are automatically created for:
- HTTP requests (via middleware)
- Inter-service HTTP calls (via `fetchWithTrace`)

### Example: View a Trace

1. Make a request:
```bash
curl -H "x-trace-id: my-trace-123" http://localhost:8081/products
```

2. Open Jaeger UI: http://localhost:16686
3. Search for trace ID: `my-trace-123`

### Environment Variables

- `JAEGER_ENABLED=true` - Enable Jaeger tracing (default: true)
- `JAEGER_ENDPOINT=http://jaeger:14268/api/traces` - Jaeger collector endpoint

## 📈 Grafana Dashboards

### Default Dashboard

A basic dashboard is pre-configured at `infra/grafana/dashboards/system-metrics.json`:

- HTTP Requests Total (requests/sec)
- HTTP Request Duration (p95)
- HTTP Response Status Codes
- Error Rate

### Adding Custom Dashboards

1. Create JSON dashboard file in `infra/grafana/dashboards/`
2. Restart Grafana or wait for auto-reload (10s interval)

### Grafana Credentials

- Username: `admin`
- Password: `admin`

## 🧪 Testing Observability

### Test Prometheus Metrics

```bash
# Generate some traffic
for i in {1..10}; do
  curl http://localhost:8081/products &
done

# Check metrics
curl http://localhost:3001/metrics | grep http_requests_total
```

### Test Jaeger Tracing

```bash
# Make request with trace ID
curl -H "x-trace-id: test-123" http://localhost:8081/products

# View in Jaeger UI
open http://localhost:16686
# Search for trace ID: test-123
```

### Test Grafana

1. Open http://localhost:3007
2. Login with admin/admin
3. Navigate to Dashboards → System Metrics Dashboard

## 📝 Code Examples

### Adding Custom Metrics

```typescript
import { inc, observe } from './libs/metrics/metrics';

// Counter
inc('orders_created_total', { service: 'order-service' });

// Histogram
observe('order_processing_duration_seconds', { service: 'order-service' }, 0.5);
```

### Adding Custom Spans

```typescript
import { startSpan, logSpan } from './libs/tracing/jaeger';
import type { TraceRequest } from './libs/tracing/trace';

function processOrder(req: TraceRequest, orderId: string) {
  const span = startSpan(req, 'process_order', { order_id: orderId });
  
  try {
    // ... processing logic ...
    logSpan(span, 'order.processed', { order_id: orderId });
  } catch (error) {
    logSpan(span, 'order.failed', { error: String(error) });
  } finally {
    span.finish();
  }
}
```

### RabbitMQ Metrics

```typescript
import { trackMessageProcessed, trackMessageFailed } from './libs/metrics/rabbitmq';

// In message handler
const startTime = Date.now();
try {
  await processMessage(msg);
  trackMessageProcessed('order.queue', 'order.created', Date.now() - startTime);
} catch (error) {
  trackMessageFailed('order.queue', 'order.created', String(error));
}
```

## 🎯 Interview Talking Points

### Prometheus

> "We expose Prometheus metrics at `/metrics` on all services. Prometheus scrapes these endpoints every 15 seconds and stores time-series data. This gives us request rates, latencies, and error rates. We can query this data to detect anomalies, set up alerts, and understand system behavior."

### Jaeger

> "We use Jaeger for distributed tracing. Every request gets a trace ID that propagates across services via HTTP headers. This lets us visualize the full request path - from API gateway through multiple services - and identify bottlenecks. For example, we can see if an order checkout is slow because of payment processing or inventory checks."

### Grafana

> "Grafana visualizes Prometheus metrics in dashboards. We have pre-configured dashboards showing request rates, latencies, and error rates. This gives ops teams a single pane of glass to monitor system health."

## 🔧 Troubleshooting

### Prometheus not scraping

- Check service health: `curl http://localhost:3001/health`
- Check metrics endpoint: `curl http://localhost:3001/metrics`
- Check Prometheus targets: http://localhost:9090/targets

### Jaeger not showing traces

- Verify `JAEGER_ENABLED=true` in service environment
- Check Jaeger logs: `docker-compose logs jaeger`
- Ensure trace ID is propagated: Check `x-trace-id` header

### Grafana not loading dashboards

- Check datasource: http://localhost:3001/api/datasources
- Verify Prometheus connection
- Check dashboard JSON syntax

## 📚 Further Reading

- [Prometheus Documentation](https://prometheus.io/docs/)
- [Jaeger Documentation](https://www.jaegertracing.io/docs/)
- [Grafana Documentation](https://grafana.com/docs/)

