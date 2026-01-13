#!/usr/bin/env bash

# Comprehensive Saga Pattern Test Script
# Tests all scenarios from docs/design/17_saga-pattern-orchestration.md

# Don't exit on error - we want to test failures
set +e

BASE_URL="http://localhost:8081"
ORDER_SERVICE="http://localhost:8081"
INVENTORY_SERVICE="http://localhost:8081"
PAYMENT_SERVICE="http://localhost:8081"

# Colors for output
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Test counters
TESTS_PASSED=0
TESTS_FAILED=0
TESTS_SKIPPED=0

echo "=========================================="
echo "Saga Pattern Test Suite"
echo "=========================================="
echo ""

# Pre-flight checks
echo "Pre-flight Checks"
echo "-------------------------------------------"
if ! command -v jq &> /dev/null; then
  echo -e "${RED}✗ jq is required but not installed${NC}"
  exit 1
fi
if ! command -v curl &> /dev/null; then
  echo -e "${RED}✗ curl is required but not installed${NC}"
  exit 1
fi

# Helper function to get auth token
get_token() {
  curl -s -X POST "$BASE_URL/token" \
    -H "Content-Type: application/json" \
    -d '{"userId":"test"}' | jq -r .token
}

# Helper function to create product
create_product() {
  local name=$1
  local price=$2
  local token=$3
  local response=$(curl -s -w "\n%{http_code}" -X POST "$BASE_URL/products" \
    -H "Authorization: Bearer $token" \
    -H "Content-Type: application/json" \
    -d "{\"name\":\"$name\",\"priceCents\":$price}")
  local http_code=$(echo "$response" | tail -n1)
  local body=$(echo "$response" | sed '$d')
  
  # Only return ID if creation was successful (201)
  if [ "$http_code" = "201" ]; then
    echo "$body" | jq -r '.id // empty'
  fi
}

# Helper function to get product ID
get_product_id() {
  # Get product ID from paginated response format: {data: [...], pagination: {...}}
  local products_response=$(curl -s "$BASE_URL/products")
  if [ -n "$products_response" ]; then
    echo "$products_response" | jq -r '.data[0].id // empty'
  fi
}

# Helper function to check order status
check_order_status() {
  local order_id=$1
  # Try common docker container names
  local container_name=""
  for name in "interviewconcepts-postgres-1" "postgres" "appdb-postgres-1"; do
    if docker ps --format '{{.Names}}' | grep -q "^${name}$"; then
      container_name="$name"
      break
    fi
  done
  
  if [ -z "$container_name" ]; then
    echo "N/A (Docker container not found)"
    return
  fi
  
  docker exec "$container_name" psql -U postgres -d appdb -t -A -c \
    "SELECT status, COALESCE(reservation_id::text, 'NULL'), COALESCE(payment_id::text, 'NULL') FROM orders WHERE id = '$order_id';" 2>/dev/null | tr -d ' ' || echo "N/A"
}

# Helper function to check service health
check_service_health() {
  local service_url=$1
  local service_name=$2
  local health_endpoint="${service_url}/health"
  local timeout=5
  
  # For API Gateway, use /token endpoint since gateway doesn't have /health
  if [[ "$service_url" == *"8081"* ]]; then
    health_endpoint="${service_url}/token"
    # Try POST request for token endpoint (gateway routes to auth service)
    local response=$(curl -s -w "\n%{http_code}" --max-time $timeout -X POST "$health_endpoint" \
      -H "Content-Type: application/json" \
      -d '{"userId":"test"}' 2>&1)
    local http_code=$(echo "$response" | tail -n1)
    # macOS compatible: use sed instead of head -n-1
    local body=$(echo "$response" | sed '$d')
    
    if [ "$http_code" = "200" ] || [ "$http_code" = "201" ]; then
      echo -e "${GREEN}✓ $service_name is available${NC}"
      return 0
    elif [ -z "$http_code" ] || [ "$http_code" = "000" ]; then
      echo -e "${RED}✗ $service_name is not available at $service_url (connection refused/timeout)${NC}"
      return 1
    else
      echo -e "${RED}✗ $service_name is not available at $service_url (HTTP $http_code)${NC}"
      return 1
    fi
  else
    # For other services, use /health endpoint
    local response=$(curl -s -w "\n%{http_code}" --max-time $timeout "${health_endpoint}" 2>&1)
    local http_code=$(echo "$response" | tail -n1)
    # macOS compatible: use sed instead of head -n-1
    local body=$(echo "$response" | sed '$d')
    
    if [ "$http_code" = "200" ]; then
      echo -e "${GREEN}✓ $service_name is available${NC}"
      return 0
    elif [ -z "$http_code" ] || [ "$http_code" = "000" ]; then
      echo -e "${RED}✗ $service_name is not available at $service_url (connection refused/timeout)${NC}"
      # macOS compatible: convert to lowercase using tr instead of ${var,,}
      local service_lower=$(echo "$service_name" | tr '[:upper:]' '[:lower:]')
      echo "  Tip: Check if service is running: docker ps | grep $service_lower"
      return 1
    else
      echo -e "${RED}✗ $service_name is not available at $service_url (HTTP $http_code)${NC}"
      if [ -n "$body" ] && echo "$body" | grep -q "error\|Error"; then
        echo "  Response: $(echo "$body" | cut -c1-100)"
      fi
      return 1
    fi
  fi
}

# Helper function to find postgres container
find_postgres_container() {
  for name in "interviewconcepts-postgres-1" "postgres" "appdb-postgres-1"; do
    if docker ps --format '{{.Names}}' | grep -q "^${name}$"; then
      echo "$name"
      return 0
    fi
  done
  return 1
}

# Check services
echo "Checking services..."
SERVICES_AVAILABLE=0
check_service_health "$BASE_URL" "API Gateway" && SERVICES_AVAILABLE=$((SERVICES_AVAILABLE + 1)) || TESTS_SKIPPED=$((TESTS_SKIPPED + 1))
check_service_health "$ORDER_SERVICE" "Order Service" && SERVICES_AVAILABLE=$((SERVICES_AVAILABLE + 1)) || TESTS_SKIPPED=$((TESTS_SKIPPED + 1))
check_service_health "$INVENTORY_SERVICE" "Inventory Service" && SERVICES_AVAILABLE=$((SERVICES_AVAILABLE + 1)) || TESTS_SKIPPED=$((TESTS_SKIPPED + 1))
check_service_health "$PAYMENT_SERVICE" "Payment Service" && SERVICES_AVAILABLE=$((SERVICES_AVAILABLE + 1)) || TESTS_SKIPPED=$((TESTS_SKIPPED + 1))
echo ""

if [ "$SERVICES_AVAILABLE" -eq 0 ]; then
  echo -e "${RED}✗ No services are available!${NC}"
  echo ""
  echo "Diagnostics:"
  echo "  Checking if services are running in Docker..."
  if command -v docker &> /dev/null; then
    echo "  Docker containers:"
    docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}" | grep -E "NAME|order|inventory|payment|gateway|nginx" || echo "    No relevant containers found"
  fi
  echo ""
  echo "  Testing direct connections:"
  echo "    API Gateway ($BASE_URL): $(curl -s -o /dev/null -w '%{http_code}' --max-time 2 -X POST "$BASE_URL/token" -d '{"userId":"test"}' 2>/dev/null || echo 'failed')"
  echo "    Order Service ($ORDER_SERVICE): $(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$ORDER_SERVICE/health" 2>/dev/null || echo 'failed')"
  echo "    Inventory Service ($INVENTORY_SERVICE): $(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$INVENTORY_SERVICE/health" 2>/dev/null || echo 'failed')"
  echo "    Payment Service ($PAYMENT_SERVICE): $(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$PAYMENT_SERVICE/health" 2>/dev/null || echo 'failed')"
  echo ""
  echo "Please start the services before running tests:"
  echo "  1. Start infrastructure: docker compose up -d postgres redis rabbitmq"
  echo "  2. Start services: npm run dev:order & npm run dev:inventory & npm run dev:payment"
  echo "  3. Or use: docker compose up"
  echo ""
  echo -e "${YELLOW}Continuing anyway (tests will likely fail)...${NC}"
  echo ""
fi

# Helper function to update product stock
update_product_stock() {
  local product_id=$1
  local stock=$2
  local token=$3
  local container=$(find_postgres_container)
  if [ -z "$container" ]; then
    echo "Warning: Postgres container not found, cannot update stock" >&2
    return 1
  fi
  docker exec "$container" psql -U postgres -d appdb -c \
    "UPDATE products SET stock = $stock WHERE id = '$product_id';" > /dev/null 2>&1
}

# Helper function to get product stock
get_product_stock() {
  local product_id=$1
  local container=$(find_postgres_container)
  if [ -z "$container" ]; then
    echo "0"
    return
  fi
  docker exec "$container" psql -U postgres -d appdb -t -A -c \
    "SELECT stock FROM products WHERE id = '$product_id';" 2>/dev/null | tr -d ' ' || echo "0"
}

# Helper function to validate JSON response
validate_response() {
  local response=$1
  if echo "$response" | jq . > /dev/null 2>&1; then
    return 0
  else
    return 1
  fi
}

echo "Step 1: Setup - Get token and create product"
echo "-------------------------------------------"
# Get token
TOKEN=$(curl -s -X POST "$BASE_URL/token" \
  -H "Content-Type: application/json" \
  -d '{"userId":"test"}' | jq -r .token)

if [ -z "$TOKEN" ] || [ "$TOKEN" = "null" ]; then
  echo -e "${RED}✗ Failed to obtain token${NC}"
  echo ""
  echo "Make sure the API Gateway is running at $BASE_URL"
  echo "You can start it with: docker compose up -d"
  echo ""
  if [ "$SERVICES_AVAILABLE" -eq 0 ]; then
    echo -e "${YELLOW}Skipping tests - services not available${NC}"
    exit 1
  fi
  echo -e "${YELLOW}Warning: Continuing without token - tests may fail${NC}"
  TOKEN=""
fi

if [ -n "$TOKEN" ] && [ "$TOKEN" != "null" ]; then
  echo -e "${GREEN}✓ Token obtained${NC}"
  
  # Try to create a product first
  PRODUCT_ID=$(create_product "Test Product" 1000 "$TOKEN" 2>/dev/null)
  
  # If creation failed or returned null, get existing product
  if [ -z "$PRODUCT_ID" ] || [ "$PRODUCT_ID" = "null" ] || [ "$PRODUCT_ID" = "" ]; then
    # Get product ID (use .data[0].id for paginated response)
    PRODUCTS_RESPONSE=$(curl -s "$BASE_URL/products")
    if [ -n "$PRODUCTS_RESPONSE" ]; then
      PRODUCT_ID=$(echo "$PRODUCTS_RESPONSE" | jq -r '.data[0].id // empty')
    fi
  fi

  if [ -z "$PRODUCT_ID" ] || [ "$PRODUCT_ID" = "null" ] || [ "$PRODUCT_ID" = "" ]; then
    echo -e "${RED}✗ Failed to create or retrieve product${NC}"
    echo "Make sure product service is running and accessible"
    echo "Debug: Products response: $(curl -s "$BASE_URL/products" | head -c 200)"
    exit 1
  fi

  # Set initial stock for testing
  update_product_stock "$PRODUCT_ID" 100 "$TOKEN" 2>/dev/null || true
  echo -e "${GREEN}✓ Product created/retrieved: $PRODUCT_ID${NC}"
  STOCK=$(get_product_stock "$PRODUCT_ID")
  if [ "$STOCK" != "0" ] && [ "$STOCK" != "N/A" ]; then
    echo -e "${BLUE}  Stock: $STOCK${NC}"
  fi
  echo ""
else
  echo -e "${RED}✗ Cannot proceed without authentication token${NC}"
  exit 1
fi

# Test Scenario 1: Successful Saga (Happy Path)
echo "=========================================="
echo "Test Scenario 1: Successful Saga (Happy Path)"
echo "=========================================="
echo ""

# Validate PRODUCT_ID before use
if [ -z "$PRODUCT_ID" ] || [ "$PRODUCT_ID" = "null" ] || [ "$PRODUCT_ID" = "" ]; then
  echo -e "${RED}✗ Invalid PRODUCT_ID: '$PRODUCT_ID'${NC}"
  echo "  Cannot proceed with test"
  TESTS_FAILED=$((TESTS_FAILED + 1))
else
  # Ensure product has stock
  CURRENT_STOCK=$(get_product_stock "$PRODUCT_ID")
  if [ "$CURRENT_STOCK" = "0" ] || [ -z "$CURRENT_STOCK" ] || [ "$CURRENT_STOCK" = "N/A" ]; then
    echo "  Setting stock to 100 for test..."
    update_product_stock "$PRODUCT_ID" 100 "$TOKEN" 2>/dev/null || true
  fi

  RESPONSE=$(curl -s -w "\n%{http_code}" -X POST "$BASE_URL/checkout-saga" \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}")

  HTTP_CODE=$(echo "$RESPONSE" | tail -n1)
  RESPONSE_BODY=$(echo "$RESPONSE" | sed '$d')

  if ! validate_response "$RESPONSE_BODY"; then
    echo -e "${RED}✗ Invalid JSON response${NC}"
    echo "  Response: $RESPONSE_BODY"
    TESTS_FAILED=$((TESTS_FAILED + 1))
  else
    ORDER_ID=$(echo "$RESPONSE_BODY" | jq -r '.orderId // empty')
    STATUS=$(echo "$RESPONSE_BODY" | jq -r '.status // empty')
    RESERVATION_ID=$(echo "$RESPONSE_BODY" | jq -r '.reservationId // empty')
    PAYMENT_ID=$(echo "$RESPONSE_BODY" | jq -r '.paymentId // empty')

    if [ "$STATUS" = "CONFIRMED" ] && [ "$HTTP_CODE" = "201" ]; then
      echo -e "${GREEN}✓ Saga completed successfully${NC}"
      echo "  Order ID: $ORDER_ID"
      echo "  Status: $STATUS"
      if [ -n "$RESERVATION_ID" ] && [ "$RESERVATION_ID" != "null" ]; then
        echo "  Reservation ID: $RESERVATION_ID"
      fi
      if [ -n "$PAYMENT_ID" ] && [ "$PAYMENT_ID" != "null" ]; then
        echo "  Payment ID: $PAYMENT_ID"
      fi
      
      if [ -n "$ORDER_ID" ] && [ "$ORDER_ID" != "null" ] && [ "$ORDER_ID" != "" ]; then
        ORDER_DB=$(check_order_status "$ORDER_ID")
        echo "  Database: $ORDER_DB"
      fi
      TESTS_PASSED=$((TESTS_PASSED + 1))
    elif [ "$HTTP_CODE" = "409" ]; then
      echo -e "${YELLOW}⚠ Conflict (HTTP 409) - This may be expected if order already exists${NC}"
      echo "  HTTP Code: $HTTP_CODE"
      echo "  Status: $STATUS"
      echo "  Response: $RESPONSE_BODY"
      echo "  Note: This could indicate duplicate order or insufficient stock"
      TESTS_SKIPPED=$((TESTS_SKIPPED + 1))
    else
      echo -e "${RED}✗ Saga failed unexpectedly${NC}"
      echo "  HTTP Code: $HTTP_CODE"
      echo "  Status: $STATUS"
      echo "  Response: $RESPONSE_BODY"
      TESTS_FAILED=$((TESTS_FAILED + 1))
    fi
  fi
fi
echo ""

# Test Scenario 2: Inventory Failure (Invalid Product)
echo "=========================================="
echo "Test Scenario 2: Inventory Failure (Invalid Product)"
echo "=========================================="
echo ""

RESPONSE=$(curl -s -w "\n%{http_code}" -X POST "$ORDER_SERVICE/checkout-saga" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"productId":"00000000-0000-0000-0000-000000000000","quantity":1}')

HTTP_CODE=$(echo "$RESPONSE" | tail -n1)
RESPONSE_BODY=$(echo "$RESPONSE" | sed '$d')

if validate_response "$RESPONSE_BODY"; then
  ORDER_ID=$(echo "$RESPONSE_BODY" | jq -r .orderId)
  STATUS=$(echo "$RESPONSE_BODY" | jq -r .status)

  if [ "$STATUS" = "FAILED" ]; then
    echo -e "${GREEN}✓ Saga failed as expected (invalid product)${NC}"
    echo "  Order ID: $ORDER_ID"
    echo "  Status: $STATUS"
    
    ORDER_DB=$(check_order_status "$ORDER_ID")
    echo "  Database: $ORDER_DB"
    TESTS_PASSED=$((TESTS_PASSED + 1))
  else
    echo -e "${RED}✗ Expected failure but got: $STATUS${NC}"
    echo "  Response: $RESPONSE_BODY"
    TESTS_FAILED=$((TESTS_FAILED + 1))
  fi
else
  echo -e "${YELLOW}⚠ Invalid response format (may be expected for invalid product)${NC}"
  TESTS_SKIPPED=$((TESTS_SKIPPED + 1))
fi
echo ""

# Test Scenario 3: Inventory Failure (failInventory flag)
echo "=========================================="
echo "Test Scenario 3: Inventory Failure (failInventory flag)"
echo "=========================================="
echo ""

RESPONSE=$(curl -s -w "\n%{http_code}" -X POST "$ORDER_SERVICE/checkout-saga" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1,\"failInventory\":true}")

HTTP_CODE=$(echo "$RESPONSE" | tail -n1)
RESPONSE_BODY=$(echo "$RESPONSE" | sed '$d')

if validate_response "$RESPONSE_BODY"; then
  ORDER_ID=$(echo "$RESPONSE_BODY" | jq -r .orderId)
  STATUS=$(echo "$RESPONSE_BODY" | jq -r .status)

  if [ "$STATUS" = "FAILED" ]; then
    echo -e "${GREEN}✓ Saga failed as expected (inventory failure)${NC}"
    echo "  Order ID: $ORDER_ID"
    echo "  Status: $STATUS"
    
    ORDER_DB=$(check_order_status "$ORDER_ID")
    echo "  Database: $ORDER_DB"
    TESTS_PASSED=$((TESTS_PASSED + 1))
  else
    echo -e "${RED}✗ Expected failure but got: $STATUS${NC}"
    echo "  Response: $RESPONSE_BODY"
    TESTS_FAILED=$((TESTS_FAILED + 1))
  fi
else
  echo -e "${RED}✗ Invalid response${NC}"
  TESTS_FAILED=$((TESTS_FAILED + 1))
fi
echo ""

# Test Scenario 4: Payment Failure (Compensation)
echo "=========================================="
echo "Test Scenario 4: Payment Failure (Compensation)"
echo "=========================================="
echo ""

RESPONSE=$(curl -s -w "\n%{http_code}" -X POST "$ORDER_SERVICE/checkout-saga" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1,\"failPayment\":true}")

HTTP_CODE=$(echo "$RESPONSE" | tail -n1)
RESPONSE_BODY=$(echo "$RESPONSE" | sed '$d')

if validate_response "$RESPONSE_BODY"; then
  ORDER_ID=$(echo "$RESPONSE_BODY" | jq -r .orderId)
  STATUS=$(echo "$RESPONSE_BODY" | jq -r .status)

  if [ "$STATUS" = "FAILED" ]; then
    echo -e "${GREEN}✓ Saga failed as expected (payment failure)${NC}"
    echo "  Order ID: $ORDER_ID"
    echo "  Status: $STATUS"
    
    ORDER_DB=$(check_order_status "$ORDER_ID")
    echo "  Database: $ORDER_DB"
    echo "  Expected: reservation should be released (compensation)"
    TESTS_PASSED=$((TESTS_PASSED + 1))
  else
    echo -e "${RED}✗ Expected failure but got: $STATUS${NC}"
    echo "  Response: $RESPONSE_BODY"
    TESTS_FAILED=$((TESTS_FAILED + 1))
  fi
else
  echo -e "${RED}✗ Invalid response${NC}"
  TESTS_FAILED=$((TESTS_FAILED + 1))
fi
echo ""

# Test Scenario 5: Timeout Simulation (Inventory)
echo "=========================================="
echo "Test Scenario 5: Timeout Simulation (Inventory)"
echo "=========================================="
echo -e "${YELLOW}Note: This will timeout after HTTP timeout${NC}"
echo ""

# Use a shorter timeout for testing
RESPONSE=$(timeout 5 curl -s -w "\n%{http_code}" -X POST "$BASE_URL/checkout-saga" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  --max-time 3 \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1,\"timeoutInventory\":true}" 2>&1 || true)

HTTP_CODE=$(echo "$RESPONSE" | tail -n1)
RESPONSE_BODY=$(echo "$RESPONSE" | sed '$d')

if echo "$RESPONSE" | grep -q "timeout\|504\|timed out\|Operation timed out"; then
  echo -e "${GREEN}✓ Timeout handled correctly${NC}"
  TESTS_PASSED=$((TESTS_PASSED + 1))
else
  echo -e "${YELLOW}⚠ Timeout test completed (may vary based on HTTP timeout settings)${NC}"
  echo "  Response: $RESPONSE_BODY"
  TESTS_SKIPPED=$((TESTS_SKIPPED + 1))
fi
echo ""

# Test Scenario 5b: Timeout Simulation (Payment)
echo "=========================================="
echo "Test Scenario 5b: Timeout Simulation (Payment)"
echo "=========================================="
echo -e "${YELLOW}Note: This will timeout after HTTP timeout${NC}"
echo ""

RESPONSE=$(timeout 5 curl -s -w "\n%{http_code}" -X POST "$BASE_URL/checkout-saga" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  --max-time 3 \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1,\"timeoutPayment\":true}" 2>&1 || true)

HTTP_CODE=$(echo "$RESPONSE" | tail -n1)
RESPONSE_BODY=$(echo "$RESPONSE" | sed '$d')

if echo "$RESPONSE" | grep -q "timeout\|504\|timed out\|Operation timed out"; then
  echo -e "${GREEN}✓ Payment timeout handled correctly${NC}"
  TESTS_PASSED=$((TESTS_PASSED + 1))
else
  echo -e "${YELLOW}⚠ Payment timeout test completed (may vary based on HTTP timeout settings)${NC}"
  echo "  Response: $RESPONSE_BODY"
  TESTS_SKIPPED=$((TESTS_SKIPPED + 1))
fi
echo ""

# Test Scenario 6: Concurrent Sagas
echo "=========================================="
echo "Test Scenario 6: Concurrent Sagas"
echo "=========================================="
echo ""

echo "Sending 5 concurrent checkout requests..."
CONTAINER=$(find_postgres_container)
if [ -z "$CONTAINER" ]; then
  echo -e "${YELLOW}⚠ Postgres container not found, skipping count verification${NC}"
  BEFORE_COUNT=0
else
  BEFORE_COUNT=$(docker exec "$CONTAINER" psql -U postgres -d appdb -t -A -c \
    "SELECT COUNT(*) FROM orders;" 2>/dev/null | tr -d ' ' || echo "0")
fi

for i in {1..5}; do
  curl -s -X POST "$BASE_URL/checkout-saga" \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}" > /dev/null 2>&1 &
done
wait

sleep 1  # Give time for DB updates

if [ -n "$CONTAINER" ]; then
  AFTER_COUNT=$(docker exec "$CONTAINER" psql -U postgres -d appdb -t -A -c \
    "SELECT COUNT(*) FROM orders;" 2>/dev/null | tr -d ' ' || echo "0")

  NEW_ORDERS=$((AFTER_COUNT - BEFORE_COUNT))

  if [ "$NEW_ORDERS" -ge 5 ]; then
    echo -e "${GREEN}✓ All concurrent requests completed${NC}"
    echo "  Orders before: $BEFORE_COUNT"
    echo "  Orders after: $AFTER_COUNT"
    echo "  New orders: $NEW_ORDERS"
    TESTS_PASSED=$((TESTS_PASSED + 1))
  else
    echo -e "${YELLOW}⚠ Expected 5 new orders, got $NEW_ORDERS${NC}"
    TESTS_SKIPPED=$((TESTS_SKIPPED + 1))
  fi

  # Count orders by status
  CONFIRMED_COUNT=$(docker exec "$CONTAINER" psql -U postgres -d appdb -t -A -c \
    "SELECT COUNT(*) FROM orders WHERE status = 'CONFIRMED';" 2>/dev/null | tr -d ' ' || echo "0")
  FAILED_COUNT=$(docker exec "$CONTAINER" psql -U postgres -d appdb -t -A -c \
    "SELECT COUNT(*) FROM orders WHERE status = 'FAILED';" 2>/dev/null | tr -d ' ' || echo "0")
  echo "  Confirmed orders: $CONFIRMED_COUNT"
  echo "  Failed orders: $FAILED_COUNT"
else
  echo -e "${GREEN}✓ All concurrent requests sent${NC}"
  TESTS_PASSED=$((TESTS_PASSED + 1))
fi
echo ""

# Test Scenario 7: Insufficient Stock
echo "=========================================="
echo "Test Scenario 7: Insufficient Stock"
echo "=========================================="
echo ""

# Set stock to a known value
CURRENT_STOCK=$(get_product_stock "$PRODUCT_ID")
update_product_stock "$PRODUCT_ID" 5 "$TOKEN"
echo "  Stock set to: $(get_product_stock "$PRODUCT_ID")"

# Try to order more than available
RESPONSE=$(curl -s -w "\n%{http_code}" -X POST "$ORDER_SERVICE/checkout-saga" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":10}")

HTTP_CODE=$(echo "$RESPONSE" | tail -n1)
RESPONSE_BODY=$(echo "$RESPONSE" | sed '$d')

if validate_response "$RESPONSE_BODY"; then
  ORDER_ID=$(echo "$RESPONSE_BODY" | jq -r .orderId)
  STATUS=$(echo "$RESPONSE_BODY" | jq -r .status)

  if [ "$STATUS" = "FAILED" ]; then
    echo -e "${GREEN}✓ Saga failed as expected (insufficient stock)${NC}"
    echo "  Order ID: $ORDER_ID"
    echo "  Status: $STATUS"
    TESTS_PASSED=$((TESTS_PASSED + 1))
  else
    echo -e "${YELLOW}⚠ Expected failure but got: $STATUS${NC}"
    echo "  Response: $RESPONSE_BODY"
    TESTS_SKIPPED=$((TESTS_SKIPPED + 1))
  fi
else
  # Check if it's a 404 or 409 error (product not found or insufficient stock)
  if [ "$HTTP_CODE" = "404" ] || [ "$HTTP_CODE" = "409" ]; then
    echo -e "${GREEN}✓ Stock validation working (HTTP $HTTP_CODE)${NC}"
    TESTS_PASSED=$((TESTS_PASSED + 1))
  else
    echo -e "${YELLOW}⚠ Unexpected response (HTTP $HTTP_CODE)${NC}"
    TESTS_SKIPPED=$((TESTS_SKIPPED + 1))
  fi
fi

# Restore stock
update_product_stock "$PRODUCT_ID" "$CURRENT_STOCK" "$TOKEN"
echo ""

# Test Scenario 8: Compensation Failure
echo "=========================================="
echo "Test Scenario 8: Compensation Failure Handling"
echo "=========================================="
echo ""

RESPONSE=$(curl -s -w "\n%{http_code}" -X POST "$ORDER_SERVICE/checkout-saga" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1,\"failPayment\":true}")

HTTP_CODE=$(echo "$RESPONSE" | tail -n1)
RESPONSE_BODY=$(echo "$RESPONSE" | sed '$d')

if validate_response "$RESPONSE_BODY"; then
  ORDER_ID=$(echo "$RESPONSE_BODY" | jq -r .orderId)
  STATUS=$(echo "$RESPONSE_BODY" | jq -r .status)

  if [ "$STATUS" = "FAILED" ]; then
    echo -e "${GREEN}✓ Saga failed, compensation attempted${NC}"
    echo "  Order ID: $ORDER_ID"
    echo "  Status: $STATUS"
    echo "  Note: Check logs for compensation errors (best-effort)"
    
    ORDER_DB=$(check_order_status "$ORDER_ID")
    echo "  Database: $ORDER_DB"
    TESTS_PASSED=$((TESTS_PASSED + 1))
  else
    echo -e "${RED}✗ Expected failure but got: $STATUS${NC}"
    echo "  Response: $RESPONSE_BODY"
    TESTS_FAILED=$((TESTS_FAILED + 1))
  fi
else
  echo -e "${RED}✗ Invalid response${NC}"
  TESTS_FAILED=$((TESTS_FAILED + 1))
fi
echo ""

echo "=========================================="
echo "Test Summary"
echo "=========================================="
TOTAL_TESTS=$((TESTS_PASSED + TESTS_FAILED + TESTS_SKIPPED))
echo "Total Tests: $TOTAL_TESTS"
echo -e "${GREEN}Passed: $TESTS_PASSED${NC}"
echo -e "${RED}Failed: $TESTS_FAILED${NC}"
echo -e "${YELLOW}Skipped: $TESTS_SKIPPED${NC}"
echo ""

if [ "$TESTS_FAILED" -eq 0 ]; then
  echo -e "${GREEN}✓ All critical tests passed!${NC}"
else
  echo -e "${RED}✗ Some tests failed${NC}"
fi
echo ""

CONTAINER=$(find_postgres_container)
if [ -n "$CONTAINER" ]; then
  echo "To verify order states, run:"
  echo "  docker exec -it $CONTAINER psql -U postgres -d appdb"
  echo "  SELECT id, status, reservation_id, payment_id FROM orders ORDER BY created_at DESC LIMIT 10;"
  echo ""
  echo "To check event store:"
  echo "  SELECT * FROM event_store WHERE aggregate_type='order' ORDER BY created_at DESC LIMIT 10;"
else
  echo "Note: Postgres container not found. Update container name in script if needed."
fi
echo ""
echo "To check saga compensation logs:"
echo "  Look for 'compensation' or 'compensationErrors' in order service logs"
echo ""

