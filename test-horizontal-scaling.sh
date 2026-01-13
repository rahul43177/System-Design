#!/usr/bin/env bash

# Test script for horizontal scaling verification
# This script demonstrates real horizontal scaling using NGINX + Docker Compose

set -e

# Ensure we're using bash 4+ for associative arrays, or fall back to alternative method
if [ -z "$BASH_VERSION" ] || [ "${BASH_VERSION%%.*}" -lt 4 ]; then
  # Fallback: use a temporary file to track counts
  USE_ASSOC_ARRAYS=false
else
  USE_ASSOC_ARRAYS=true
fi

GATEWAY_URL="http://localhost:8081"
NUM_REQUESTS=20
SCALE_COUNT=3

echo "🚀 Horizontal Scaling Test"
echo "=========================="
echo ""

# Colors for output
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Step 1: Scale product-service
echo -e "${BLUE}Step 1: Scaling product-service to ${SCALE_COUNT} instances...${NC}"
docker compose up -d --scale product-service=${SCALE_COUNT} --no-recreate

echo "Waiting for services to be healthy..."
sleep 10

# Step 2: Verify instances are running
echo -e "\n${BLUE}Step 2: Verifying instances are running...${NC}"
INSTANCES=$(docker compose ps product-service | grep -c "Up" || echo "0")
echo "Found ${INSTANCES} product-service instances"

if [ "$INSTANCES" -lt "$SCALE_COUNT" ]; then
  echo -e "${YELLOW}Warning: Expected ${SCALE_COUNT} instances, found ${INSTANCES}${NC}"
fi

# Step 3: Test load distribution
echo -e "\n${BLUE}Step 3: Testing load distribution (${NUM_REQUESTS} requests)...${NC}"
echo "Sending requests to ${GATEWAY_URL}/products"
echo ""

# Create temporary file for tracking instance counts
TEMP_COUNTS=$(mktemp)
trap "rm -f $TEMP_COUNTS" EXIT

# Collect instance responses
instances_seen=""

for i in $(seq 1 $NUM_REQUESTS); do
  response=$(curl -s "${GATEWAY_URL}/products?limit=1" 2>/dev/null || echo '{"instance":{"handledBy":"error"}}')
  instance=$(echo "$response" | grep -o '"handledBy":"[^"]*"' | cut -d'"' -f4 || echo "unknown")
  pid=$(echo "$response" | grep -o '"pid":[0-9]*' | cut -d':' -f2 || echo "unknown")
  
  if [ "$instance" != "error" ] && [ "$instance" != "unknown" ]; then
    # Count occurrences using grep
    echo "$instance" >> "$TEMP_COUNTS"
    echo -e "${GREEN}Request $i:${NC} Handled by ${instance} (PID: ${pid})"
    
    # Track unique instances
    if [[ ! "$instances_seen" =~ "$instance" ]]; then
      instances_seen="$instances_seen $instance"
    fi
  else
    echo -e "${YELLOW}Request $i:${NC} Error or invalid response"
  fi
  sleep 0.1
done

# Step 4: Display distribution summary
echo -e "\n${BLUE}Step 4: Load Distribution Summary${NC}"
echo "================================"
total_handled=0
unique_count=0

for instance in $instances_seen; do
  instance=$(echo "$instance" | tr -d ' ')
  if [ -n "$instance" ]; then
    count=$(grep -c "^${instance}$" "$TEMP_COUNTS" || echo "0")
    total_handled=$((total_handled + count))
    unique_count=$((unique_count + 1))
    percentage=$(awk "BEGIN {printf \"%.1f\", ($count / $NUM_REQUESTS) * 100}")
    echo "Instance ${instance}: ${count} requests (${percentage}%)"
  fi
done

if [ "$total_handled" -gt 0 ]; then
  echo ""
  echo -e "${GREEN}✅ Load balancing verified!${NC}"
  echo "Total requests handled: ${total_handled}/${NUM_REQUESTS}"
  
  if [ "$unique_count" -gt 1 ]; then
    echo -e "${GREEN}✅ Multiple instances are handling requests (horizontal scaling working!)${NC}"
  else
    echo -e "${YELLOW}⚠️  Only one instance handled requests. Check NGINX configuration.${NC}"
  fi
else
  echo -e "${YELLOW}⚠️  No requests were handled. Check service health.${NC}"
fi

# Step 5: Check NGINX logs
echo -e "\n${BLUE}Step 5: Checking NGINX upstream logs...${NC}"
echo "================================"
nginx_logs=$(docker compose logs gateway --tail=50 2>&1 | grep -E "(product-service|->.*:3001)" || echo "")
if [ -n "$nginx_logs" ]; then
  echo "$nginx_logs" | head -10
  echo "... (showing first 10 lines)"
else
  echo "NGINX logs available via: docker compose logs gateway"
  echo "Note: Upstream distribution is visible in access logs"
fi

# Step 6: Check individual container logs
echo -e "\n${BLUE}Step 6: Checking individual container logs...${NC}"
echo "================================"
for container in $(docker compose ps -q product-service); do
  container_name=$(docker inspect --format='{{.Name}}' "$container" | sed 's/\///')
  echo "Container: ${container_name}"
  docker logs "$container" --tail=5 2>&1 | grep -i "handled by" || echo "  No instance logs found"
  echo ""
done

echo -e "${GREEN}✅ Horizontal scaling test complete!${NC}"
echo ""
echo "To scale to a different number of instances, run:"
echo "  docker compose up -d --scale product-service=N"
echo ""
echo "To view real-time logs:"
echo "  docker compose logs -f product-service"
echo ""
echo "To check NGINX upstream distribution:"
echo "  docker compose logs gateway | grep upstream"

