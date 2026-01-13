#!/usr/bin/env bash

TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)

curl -X POST http://localhost:8081/products \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Test Product","priceCents":1000}'
# PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')