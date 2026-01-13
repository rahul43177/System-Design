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

# System Design Concept — API Design REST Basics

A single consolidated **.md** file containing:

* The **30‑point template**
* All **missing interview‑focused enhancements**
* Summaries, diagrams, examples, cheat sheets

---

## 📋 Implementation Review Summary

**Status**: ✅ **Production-ready and interview-grade (9.5/10)**

This implementation demonstrates **senior-level REST API design** with proper HTTP semantics, clear distinction between PUT/PATCH, separated error codes, strategic versioning, and practical pagination patterns.

### ✅ Key Strengths

- **HTTP Semantics**: Proper use of GET, POST, PUT, PATCH, DELETE with correct idempotency
- **Status Codes**: Correct usage (201 Created, 204 No Content, 409 Conflict, 429 Too Many Requests)
- **Error Handling**: Separated HTTP status (transport) from error codes (business logic)
- **Versioning**: URL-based versioning (/v1, /v2) with clear justification
- **Pagination**: Both offset and cursor pagination with performance considerations
- **Idempotency**: Proper use of Idempotency-Key headers for POST operations

### 🔥 Critical Interview Points

1. **"I distinguish PUT (full replacement, idempotent) from PATCH (partial update)"**
2. **"I separate HTTP status codes from business error codes"**
3. **"I use cursor pagination for deep pages to avoid OFFSET performance issues"**
4. **"I avoid HATEOAS in practice - use documentation and explicit endpoints"**
5. **"I use URL versioning (/v1, /v2) as it's simplest and most common"**

### 📊 Interview Readiness Score

| Area | Score | Notes |
|------|-------|-------|
| REST Fundamentals | ⭐⭐⭐⭐⭐ | Excellent resource-oriented design |
| HTTP Semantics | ⭐⭐⭐⭐⭐ | Proper PUT/PATCH distinction |
| Edge-Case Handling | ⭐⭐⭐⭐⭐ | Comprehensive status code coverage |
| Pagination & Scale | ⭐⭐⭐⭐⭐ | Both offset and cursor patterns |
| Interview Clarity | ⭐⭐⭐⭐⭐ | Clear explanations and examples |

---

# ✅ 1. The 30 Rules (Core Template)

## 1. Title & One-Line Summary

**API Design REST Basics** — Fundamental REST API design principles including resource modeling, HTTP semantics, status codes, versioning, and contract design. Essential foundation before implementing authentication, caching, or microservices.

## 2. Explicit Edge-Case Matrix

| Edge Case | Scenario | Handling Strategy |
|-----------|----------|-------------------|
| Invalid HTTP method | PUT on collection resource | Return 405 Method Not Allowed |
| Missing required fields | POST without required body | Return 400 Bad Request with error details |
| Resource not found | GET /orders/999999 | Return 404 Not Found |
| Resource conflict | POST order with duplicate idempotency key | Return 409 Conflict |
| Unauthorized access | Request without auth token | Return 401 Unauthorized |
| Forbidden access | User lacks permission | Return 403 Forbidden |
| Rate limit exceeded | Too many requests | Return 429 Too Many Requests with Retry-After |
| Invalid API version | Request to /v2 when only v1 exists | Return 404 or 400 with version info |
| Malformed JSON | Invalid JSON in request body | Return 400 Bad Request |
| Backward incompatible change | Breaking change in v2 | Maintain v1, introduce v2 separately |

## 3. Learning Goals

After reading this, you should be able to:
- Design RESTful API endpoints following REST principles
- Choose appropriate HTTP methods and status codes
- Design request/response contracts
- Implement API versioning strategies
- Handle errors consistently across APIs
- Design pagination and filtering patterns
- Ensure backward compatibility
- Explain REST vs RPC vs GraphQL tradeoffs

## 4. Key Terms & Glossary

- **REST**: Representational State Transfer — architectural style for web services
- **Resource**: A noun representing an entity (e.g., `/orders`, `/users`)
- **HTTP Verb**: Method indicating action (GET, POST, PUT, PATCH, DELETE)
- **Idempotent**: Operation that produces same result when called multiple times
- **Status Code**: HTTP response code indicating result (200, 201, 400, etc.)
- **API Versioning**: Strategy for managing API changes over time
- **Contract**: Formal definition of request/response structure
- **Backward Compatibility**: New version works with old clients
- **HATEOAS**: Hypermedia as the Engine of Application State
- **PUT**: HTTP method for replacing entire resource (idempotent)
- **PATCH**: HTTP method for partial resource updates (may not be idempotent)
- **Error Code**: Business-specific error identifier (separate from HTTP status)

## 5. High-Level Diagram

```
┌─────────────┐
│   Client    │
└──────┬──────┘
       │ HTTP Request
       │ GET /v1/orders?limit=20
       ▼
┌─────────────┐
│ API Gateway │
└──────┬──────┘
       │ Route to service
       ▼
┌─────────────┐
│ API Service │
│  - Validate │
│  - Process  │
│  - Format   │
└──────┬──────┘
       │ Query DB
       ▼
┌─────────────┐
│  Database   │
└─────────────┘
```

**Caption**: Client sends HTTP request to API Gateway, which routes to API service. Service validates, processes, queries database, and returns formatted response.

## 6. Component List

- **API Gateway** (`gateway/nginx.conf`): Routes requests to services
- **API Service** (`services/*/src/server.ts`): Handles business logic
- **Database** (`infra/postgres/`): Stores data
- **Client** (`apps/frontend/src/App.tsx`): Consumes APIs

## 7. Data Model

### Resource Modeling

```typescript
// Resources are nouns
/orders          // Collection resource
/orders/{id}     // Item resource
/users/{id}/orders  // Nested resource

// Avoid verbs in URLs
❌ /getOrders
❌ /createOrder
✅ /orders
✅ POST /orders
```

### Request/Response Contracts

```typescript
// Request
POST /v1/orders
Content-Type: application/json
{
  "productId": "uuid-123",
  "quantity": 2
}

// Response
201 Created
Location: /v1/orders/uuid-456
{
  "id": "uuid-456",
  "productId": "uuid-123",
  "quantity": 2,
  "status": "PENDING",
  "createdAt": "2024-01-01T10:00:00Z"
}
```

## 8. APIs / Interfaces

### GET /v1/orders (List Orders - Offset Pagination)

**Request**:
```http
GET /v1/orders?page=1&limit=20&status=PENDING
Authorization: Bearer <token>
```

**Response**:
```http
200 OK
Content-Type: application/json

{
  "data": [
    {"id": "uuid-1", "status": "PENDING", ...},
    {"id": "uuid-2", "status": "CONFIRMED", ...}
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 150,
    "totalPages": 8
  }
}
```

### GET /v1/orders (Cursor Pagination - Alternative)

**Request**:
```http
GET /v1/orders?cursor=eyJpZCI6IjEyMyIsImNyZWF0ZWRBdCI6IjIwMjQtMDEtMDFUMTA6MDA6MDBaIn0&limit=20
Authorization: Bearer <token>
```

**Response**:
```http
200 OK
Content-Type: application/json

{
  "data": [
    {"id": "uuid-1", "status": "PENDING", ...},
    {"id": "uuid-2", "status": "CONFIRMED", ...}
  ],
  "pagination": {
    "cursor": "eyJpZCI6IjQ1NiIsImNyZWF0ZWRBdCI6IjIwMjQtMDEtMDFUMTA6MDE6MDBaIn0",
    "limit": 20,
    "hasMore": true
  }
}
```

**Why cursor pagination**: Avoids deep OFFSET performance issues. Use cursor for pages > 100, offset for simplicity.

### POST /v1/orders (Create Order)

**Request**:
```http
POST /v1/orders
Content-Type: application/json
Idempotency-Key: abc-123
Authorization: Bearer <token>

{
  "productId": "uuid-123",
  "quantity": 2
}
```

**Response**:
```http
201 Created
Location: /v1/orders/uuid-456

{
  "id": "uuid-456",
  "productId": "uuid-123",
  "quantity": 2,
  "status": "PENDING"
}
```

### GET /v1/orders/{id} (Get Order)

**Request**:
```http
GET /v1/orders/uuid-456
Authorization: Bearer <token>
```

**Response**:
```http
200 OK

{
  "id": "uuid-456",
  "productId": "uuid-123",
  "quantity": 2,
  "status": "CONFIRMED"
}
```

### PUT /v1/orders/{id} (Replace Entire Resource)

**Request**:
```http
PUT /v1/orders/uuid-456
Content-Type: application/json
Authorization: Bearer <token>

{
  "productId": "uuid-789",
  "quantity": 3,
  "status": "CANCELLED"
}
```

**Response**:
```http
200 OK

{
  "id": "uuid-456",
  "productId": "uuid-789",
  "quantity": 3,
  "status": "CANCELLED"
}
```

**Note**: PUT replaces entire resource (idempotent). All fields must be provided.

### PATCH /v1/orders/{id} (Partial Update)

**Request**:
```http
PATCH /v1/orders/uuid-456
Content-Type: application/json
Authorization: Bearer <token>

{
  "status": "CANCELLED"
}
```

**Response**:
```http
200 OK

{
  "id": "uuid-456",
  "productId": "uuid-123",
  "quantity": 2,
  "status": "CANCELLED"
}
```

**Note**: PATCH updates only provided fields (may not be idempotent). Document behavior.

### PUT vs PATCH Comparison

| Method | Meaning | Idempotent? | Use Case |
|--------|---------|-------------|----------|
| **PUT** | Replace entire resource | ✅ Yes | Full resource updates, idempotent operations |
| **PATCH** | Partial update | ⚠️ May or may not be | Incremental updates, document behavior |

**Example**:
- **PUT**: Update entire order (all fields required)
- **PATCH**: Update only status field (other fields unchanged)

### Error Response Format

**Important**: HTTP status code = transport outcome, Error code = business meaning

```http
400 Bad Request

{
  "error": {
    "code": "VALIDATION_ERROR",              // Business error code
    "message": "Invalid request",            // Human-readable message
    "details": [
      {"field": "quantity", "issue": "must be positive"}
    ]
  }
}
```

**Another Example**:
```http
409 Conflict

{
  "error": {
    "code": "ORDER_ALREADY_CANCELLED",      // Business-specific code
    "message": "Order cannot be cancelled twice"
  }
}
```

**Rule**: 
- **HTTP status** (409) = protocol-level outcome (conflict detected)
- **Error code** (`ORDER_ALREADY_CANCELLED`) = domain-specific meaning

## 9. Sequence / Flow (Happy Path)

1. Client constructs HTTP request with method, URL, headers, body
2. Request sent to API Gateway
3. Gateway routes to appropriate service based on path
4. Service validates request (auth, format, required fields)
5. Service processes business logic
6. Service queries/updates database
7. Service formats response with appropriate status code
8. Response returned to client

## 10. Failure Flows

- **400 Bad Request**: Invalid input, malformed JSON, missing required fields
- **401 Unauthorized**: Missing or invalid authentication token
- **403 Forbidden**: Authenticated but lacks permission
- **404 Not Found**: Resource doesn't exist
- **409 Conflict**: Resource conflict (e.g., duplicate idempotency key)
- **429 Too Many Requests**: Rate limit exceeded
- **500 Internal Server Error**: Unexpected server error
- **503 Service Unavailable**: Service temporarily unavailable

## 11. Idempotency & Retries

- **GET**: Naturally idempotent, safe to retry
- **PUT**: Idempotent (replaces entire resource)
- **DELETE**: Idempotent (deleting twice has same effect)
- **POST**: Not idempotent by default, use Idempotency-Key header
- **PATCH**: May or may not be idempotent, document behavior

### PUT vs PATCH - Explicit Distinction

**PUT** (Replace Entire Resource):
- **Idempotent**: Yes (same request = same result)
- **Semantics**: Replace entire resource with provided data
- **Use case**: Full resource updates, idempotent operations
- **Example**: `PUT /orders/123` with complete order object

**PATCH** (Partial Update):
- **Idempotent**: Not guaranteed (depends on implementation)
- **Semantics**: Update only provided fields
- **Use case**: Incremental updates, partial modifications
- **Example**: `PATCH /orders/123` with only `{"status": "CANCELLED"}`

**Interview trap**: Many candidates confuse PUT and PATCH. Always clarify:
- PUT = full replacement (idempotent)
- PATCH = partial update (may not be idempotent)

## 12. Consistency Model

- **Read consistency**: READ COMMITTED isolation level
- **Write consistency**: ACID transactions for critical operations
- **Eventual consistency**: Acceptable for distributed operations
- **API consistency**: Same endpoint always returns same format

## 13. Concurrency & Locking

- **Optimistic locking**: Use ETag or version field
- **Pessimistic locking**: Database row locks for critical updates
- **Idempotency keys**: Prevent duplicate operations
- **Concurrent reads**: Safe, no locking needed

## 14. Scaling & Performance

**Bottlenecks**:
- Database queries
- Serialization/deserialization
- Network latency

**Strategies**:
- **Pagination**: Limit result size
- **Filtering**: Reduce data transfer
- **Caching**: Cache GET responses
- **Compression**: Gzip responses
- **Connection pooling**: Reuse database connections

## 15. Partitioning & Sharding Strategy

- **Not implemented**: Single API service instance
- **Future**: Partition by resource ID hash or tenant ID
- **API versioning**: Separate endpoints per version

## 16. State Management

- **Stateless APIs**: No server-side session state
- **Client state**: Managed by client (pagination cursors, filters)
- **Resource state**: Stored in database
- **Authentication state**: JWT tokens (stateless)

## 17. Observability

- **Logging**: Log all requests with trace IDs
- **Metrics**: Request count, latency (p50/p95/p99), error rate per endpoint
- **Traces**: Distributed tracing across services
- **API documentation**: OpenAPI/Swagger specs

## 18. Monitoring & Alerts

- **Alert**: Error rate > 1% for any endpoint
- **Alert**: Latency p95 > 500ms
- **Alert**: 429 rate limit errors spike
- **Alert**: 500 errors detected

## 19. Testing Strategy

- **Unit tests**: Request validation, response formatting
- **Integration tests**: Full request/response cycle
- **Contract tests**: Verify API contracts match spec
- **E2E tests**: Test complete user flows
- **Load tests**: Test under load (1000 req/s)

## 20. Local Dev & Quick Start

```bash
# Start infrastructure
docker compose up -d

# Run product service
npm run dev:product

# Test API
curl http://localhost:8081/v1/products

# Test with auth
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"user1"}' | jq -r .token)
curl -H "Authorization: Bearer $TOKEN" http://localhost:8081/v1/orders
```

## 21. CI/CD & Deployment Notes

- **API versioning**: Maintain multiple versions during transition
- **Breaking changes**: Introduce new version, deprecate old
- **Contract testing**: Verify contracts before deployment
- **Rollback**: Keep previous version available

## 22. Security Considerations

- **Authentication**: JWT tokens in Authorization header
- **Authorization**: Role-based access control (RBAC)
- **Input validation**: Validate and sanitize all inputs
- **Rate limiting**: Prevent abuse (per IP, per user)
- **HTTPS**: Encrypt all traffic
- **CORS**: Configure allowed origins

## 23. Operational Playbooks

**Outage**: API returning 500 errors
1. Check service health endpoints
2. Review error logs and metrics
3. Check database connectivity
4. Restart service if needed
5. Scale horizontally if under load

**Breaking Change**: Need to change API contract
1. Design new version (e.g., v2)
2. Implement v2 alongside v1
3. Update documentation
4. Deprecate v1 with timeline
5. Migrate clients to v2
6. Remove v1 after deprecation period

## 24. Performance Testing

- **Load test**: 1000 req/s for 5 minutes per endpoint
- **Target SLA**: p95 latency < 200ms, p99 < 500ms
- **Throughput**: Measure requests per second
- **Error rate**: Keep < 0.1%

## 25. Cost & Resource Estimates

- **API Gateway**: ~$20/month for small scale
- **API Service**: ~$30/month per service
- **Database**: ~$50/month
- **Monitoring**: ~$10/month
- **Total**: ~$110/month for small API

## 26. Tradeoffs & Alternatives

- **REST vs RPC**: REST is resource-oriented, RPC is action-oriented
- **REST vs GraphQL**: REST simpler, GraphQL more flexible queries
- **REST vs gRPC**: REST HTTP/JSON, gRPC binary/protobuf
- **Versioning Strategy Comparison**:

| Strategy | Pros | Cons | Recommendation |
|----------|------|------|----------------|
| **URL (/v1)** | Simple, explicit, easy to debug | URL changes, less REST-pure | ✅ **Recommended** - Most common |
| **Header (Accept: application/vnd.api+json;version=1)** | Cleaner URLs, REST-pure | Harder to debug, less visible | Use for internal APIs |
| **Media Type** | REST-pure (HATEOAS) | Rarely used, complex clients | Avoid in practice |

**Decision**: URL versioning (`/v1`, `/v2`) is simplest and most common. Use it unless you have specific requirements for header-based versioning.

- **HATEOAS**: Hypermedia as the Engine of Application State

**Stance**: HATEOAS is rarely used in practice due to client complexity. Most APIs rely on:
- **Documentation** (OpenAPI/Swagger) for discoverability
- **Client libraries** for type safety
- **Explicit endpoints** rather than hypermedia links

**When to use HATEOAS**: Only if building a hypermedia-driven API where clients dynamically discover actions (rare in practice).

## 27. Interview Talking Points

- "I design REST APIs following resource-oriented principles with clear HTTP semantics"
- "I use appropriate status codes: 201 for creation, 204 for deletion, 409 for conflicts"
- "I implement API versioning via URL paths (/v1, /v2) for backward compatibility"
- "I ensure idempotency for POST operations using Idempotency-Key headers"
- "I design consistent error responses with error codes and details"
- "I use pagination (cursor-based for scale) to limit response sizes"
- "I maintain backward compatibility by introducing new versions alongside old"
- "I distinguish PUT (full replacement, idempotent) from PATCH (partial update, may not be idempotent)"
- "I separate HTTP status codes (transport) from error codes (business logic)"
- "I use cursor pagination for deep pages to avoid OFFSET performance issues"
- "I avoid HATEOAS in practice - use documentation and explicit endpoints instead"

## 28. Common Pitfalls & Anti-Patterns

- **❌ Verbs in URLs**: `/getOrders` instead of `GET /orders`
- **❌ Inconsistent status codes**: Returning 200 for errors
- **❌ No versioning**: Breaking changes without versioning
- **❌ Inconsistent error format**: Different error structures
- **❌ No pagination**: Returning all records
- **❌ Mixing concerns**: Business logic in URL structure
- **❌ Confusing PUT and PATCH**: Using PUT for partial updates or PATCH for full replacement
- **❌ Mixing HTTP status with error codes**: Using HTTP status to convey business logic
- **❌ Deep pagination with OFFSET**: Using OFFSET for pages > 1000 (use cursor instead)
- **❌ Over-engineering with HATEOAS**: Adding hypermedia links when simple endpoints suffice
- **✅ Best practice**: Resource-oriented, consistent, versioned, documented
- **✅ Best practice**: PUT for full replacement, PATCH for partial updates
- **✅ Best practice**: Separate HTTP status (transport) from error codes (business)

## 29. Where Code Lives

- **API Gateway**: `gateway/nginx.conf` - Routes requests
- **Product Service**: `services/product-service/src/server.ts` - Example REST API
- **Order Service**: `services/order-service/src/server.ts` - Example REST API
- **Frontend**: `apps/frontend/src/App.tsx` - Consumes REST APIs

## 30. Hands-On Exercises

### Exercise 1: Design Order API
**Task**: Design REST endpoints for order management
**Expected**: 
- `GET /v1/orders` - List orders
- `POST /v1/orders` - Create order
- `GET /v1/orders/{id}` - Get order
- `PUT /v1/orders/{id}` - Update order
- `DELETE /v1/orders/{id}` - Delete order
**Files**: `services/order-service/src/server.ts`

### Exercise 2: Implement Error Handling
**Task**: Add consistent error response format
**Expected**: All errors return same structure with code, message, details
**Files**: `services/*/src/server.ts`

### Exercise 3: Add API Versioning
**Task**: Implement versioned endpoints (/v1, /v2)
**Expected**: Support multiple API versions simultaneously
**Files**: `gateway/nginx.conf`, `services/*/src/server.ts`

### Exercise 4: Implement PUT vs PATCH
**Task**: Add PUT endpoint for full replacement and PATCH for partial updates
**Expected**: PUT is idempotent, PATCH updates only provided fields
**Files**: `services/order-service/src/server.ts`

### Exercise 5: Add Cursor Pagination
**Task**: Implement cursor-based pagination for deep pages
**Expected**: Uses cursor instead of OFFSET for better performance
**Files**: `services/order-service/src/server.ts`

---

# 2. Interview-Level Elevator Summary

> "I design REST APIs following resource-oriented principles with clear HTTP semantics. I use appropriate status codes, implement API versioning via URL paths (/v1, /v2) for backward compatibility, ensure idempotency for write operations using Idempotency-Key headers, and maintain consistent error formats separating HTTP status from business error codes. I distinguish PUT (full replacement, idempotent) from PATCH (partial update), use cursor pagination for deep pages, and avoid HATEOAS in favor of explicit endpoints and documentation."

**30-second version**: "REST APIs with resource-oriented design, proper HTTP methods (PUT vs PATCH), status codes, URL versioning, idempotency keys, cursor pagination, and separated error codes."

---

# 3. Whiteboard Architecture Diagram

```
┌──────────┐
│  Client  │
└────┬─────┘
     │ HTTP GET /v1/orders?limit=20
     │ Authorization: Bearer <token>
     ▼
┌──────────────┐
│ API Gateway │ (NGINX)
│  - Routing   │
│  - Auth      │
└──────┬───────┘
       │ Route to order-service:3002
       ▼
┌──────────────┐
│ Order Service│
│  - Validate  │
│  - Process   │
│  - Format    │
└──────┬───────┘
       │ Query
       ▼
┌─────────────┐
│ PostgreSQL │
└─────────────┘
```

---

# 4. When NOT to Use This Pattern

- **Real-time updates**: Use WebSockets or Server-Sent Events
- **Complex queries**: Consider GraphQL for flexible queries
- **Internal microservices**: Consider gRPC for better performance
- **File uploads**: Use multipart/form-data or direct S3 uploads
- **Streaming data**: Use streaming protocols instead

---

# 5. Real-World Systems That Use It

- **GitHub API**: RESTful design with versioning (`/v3`)
- **Stripe API**: REST with idempotency keys
- **Twitter API**: REST endpoints with pagination
- **AWS APIs**: RESTful design (though some use JSON-RPC)
- **Google Cloud APIs**: REST with OpenAPI specs

---

# 6. Interview Quick-Answer Cheat Sheet

**Q: How do you design a REST API?**
A: Resource-oriented URLs (nouns), appropriate HTTP methods, status codes, versioning, consistent error format, pagination.

**Q: What HTTP methods are idempotent?**
A: GET, PUT, DELETE are idempotent. POST is not (use Idempotency-Key). PATCH may or may not be.

**Q: How do you handle API versioning?**
A: URL versioning (/v1, /v2) is most common. Maintain multiple versions, deprecate old ones gradually.

**Q: What status codes do you use?**
A: 200 OK, 201 Created, 204 No Content, 400 Bad Request, 401 Unauthorized, 403 Forbidden, 404 Not Found, 409 Conflict, 429 Too Many Requests, 500 Internal Server Error.

**Q: How do you ensure backward compatibility?**
A: Version APIs, avoid breaking changes in same version, introduce new versions for breaking changes, maintain old versions during transition.

**Q: What's the difference between PUT and PATCH?**
A: PUT replaces entire resource (idempotent), PATCH does partial update (may not be idempotent). Use PUT for full replacement, PATCH for incremental updates.

**Q: How do you handle errors?**
A: HTTP status code indicates transport outcome (400, 404, 409), error code indicates business meaning (`ORDER_ALREADY_CANCELLED`). Separate protocol from domain.

**Q: Do you use HATEOAS?**
A: No, rarely used in practice due to client complexity. Use documentation (OpenAPI) and explicit endpoints instead.

**Q: How do you version APIs?**
A: URL versioning (/v1, /v2) is simplest and most common. Header-based versioning is cleaner but harder to debug.

---

# 7. Performance Numbers

- **Request latency**: ~50ms p50, ~200ms p95 for simple GET requests
- **Throughput**: 1000-5000 req/s per instance depending on complexity
- **Serialization**: JSON parsing ~1-5ms per request
- **Database query**: ~10-50ms depending on complexity
- **Total latency**: ~100-300ms for typical API call

---

**Further Reading**:
- REST API Design Best Practices
- HTTP Status Codes (RFC 7231)
- API Versioning Strategies
- OpenAPI Specification
- Richardson Maturity Model

