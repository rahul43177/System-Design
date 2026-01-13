# System Design Concept — Configuration Management

## How to Test Configuration Management

This guide shows **exactly how to test** configuration management including environment variables, feature flags, and runtime configuration.

---

## 🧪 Testing Overview

**What we're testing**: Configuration management via environment variables, feature flags, and configuration validation.

**Code Locations**:
- Environment config: `services/*/src/server.ts` (process.env)
- Feature flags: To be implemented
- Config validation: Startup checks

---

## ✅ Test Scenario 1: Environment Variable Configuration

### Backend Testing

**Step 1**: Set environment variables
```bash
export RATE_LIMIT=100
export TIMEOUT_MS=2000
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/appdb
```

**Step 2**: Start service with config
```bash
RATE_LIMIT=100 TIMEOUT_MS=2000 npm run dev:product
```

**Step 3**: Verify config loaded
```bash
# Check logs for config values
# Should show: rateLimit=100, timeoutMs=2000
```

**Step 4**: Test behavior matches config
```bash
# Rate limit should be 100
for i in {1..110}; do
  curl http://localhost:8081/products &
done
wait
# First 100: 200 OK
# After: 429 (matches RATE_LIMIT=100)
```

**Expected Result**:
- Environment variables loaded
- Service behavior matches config
- Config changes require restart

---

## ✅ Test Scenario 2: Missing Environment Variable (Fail Fast)

### Backend Testing

**Step 1**: Remove required env var
```bash
unset DATABASE_URL
```

**Step 2**: Start service
```bash
npm run dev:product
# Should fail at startup with clear error
```

**Step 3**: Verify error message
```bash
# Error: DATABASE_URL is required
# Service does not start
```

**Expected Result**:
- Missing required config detected
- Service fails fast at startup
- Clear error message

---

## ✅ Test Scenario 3: Default Values

### Backend Testing

**Step 1**: Start without optional config
```bash
# Don't set RATE_LIMIT
npm run dev:product
```

**Step 2**: Verify defaults used
```bash
# Rate limit should use default (e.g., 100)
# Check logs: rateLimit=100 (default)
```

**Step 3**: Override with env var
```bash
RATE_LIMIT=50 npm run dev:product
# Rate limit should be 50
```

**Expected Result**:
- Defaults used when not configured
- Env vars override defaults
- Sensible defaults provided

---

## ✅ Test Scenario 4: Feature Flags

### Backend Testing

**Step 1**: Enable feature flag
```bash
export ENABLE_NEW_CHECKOUT=true
npm run dev:order
```

**Step 2**: Test new feature
```bash
TOKEN=$(curl -X POST http://localhost:8081/token -d '{"userId":"test"}' | jq -r .token)
PRODUCT_ID=$(curl http://localhost:8081/products | jq -r '.[0].id')

curl -X POST http://localhost:8081/checkout \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"productId\":\"$PRODUCT_ID\",\"quantity\":1}"
# Should use new checkout logic
```

**Step 3**: Disable feature flag
```bash
export ENABLE_NEW_CHECKOUT=false
npm run dev:order
# Should use old checkout logic
```

**Expected Result**:
- Feature flags control behavior
- Can enable/disable without code changes
- A/B testing possible

---

## ✅ Test Scenario 5: Configuration Validation

### Backend Testing

**Step 1**: Invalid configuration
```bash
export RATE_LIMIT=-10  # Invalid (negative)
npm run dev:product
# Should fail validation
```

**Step 2**: Verify validation error
```bash
# Error: RATE_LIMIT must be positive
# Service does not start
```

**Step 3**: Valid configuration
```bash
export RATE_LIMIT=100  # Valid
npm run dev:product
# Should start successfully
```

**Expected Result**:
- Invalid config rejected
- Validation at startup
- Clear validation errors

---

## ✅ Test Scenario 6: Docker Compose Configuration

### Backend Testing

**Step 1**: Check docker-compose.yml
```yaml
# In docker-compose.yml
services:
  product-service:
    environment:
      - RATE_LIMIT=100
      - TIMEOUT_MS=2000
```

**Step 2**: Start with Docker Compose
```bash
docker compose up -d product-service
```

**Step 3**: Verify config applied
```bash
docker exec -it <container> env | grep RATE_LIMIT
# Should show: RATE_LIMIT=100
```

**Expected Result**:
- Docker Compose sets env vars
- Config applied to containers
- Consistent across environments

---

## ✅ Test Scenario 7: Runtime Configuration Reload (Advanced)

### Backend Testing

**Step 1**: Implement config reload endpoint
```typescript
// GET /config/reload
app.get('/config/reload', async (req, res) => {
  await reloadConfig();
  res.json({ status: 'reloaded' });
});
```

**Step 2**: Change config file
```bash
# Update config file
echo "RATE_LIMIT=200" > .env.local
```

**Step 3**: Reload config
```bash
curl http://localhost:3001/config/reload
# Config reloaded without restart
```

**Expected Result**:
- Config reloaded at runtime
- No service restart needed
- Changes take effect immediately

---

## 🎯 Frontend Testing Scenarios

### Scenario A: Feature Flag UI

**Steps**:
1. Check feature flag status
2. Show/hide features based on flag
3. Test A/B variants
4. Track feature usage

**Expected**: Features controlled by flags

---

### Scenario B: Configuration-Driven UI

**Steps**:
1. Load UI config from API
2. Render UI based on config
3. Update UI when config changes
4. Fallback to defaults

**Expected**: UI adapts to configuration

---

## 🔍 Edge Cases to Test

| Edge Case | Test Method | Expected Behavior |
|-----------|-------------|-------------------|
| Missing required config | Unset env var | Fail fast at startup |
| Invalid config value | Negative number | Validation error |
| Config file not found | Missing file | Use defaults or fail |
| Runtime config change | Reload endpoint | Changes applied |
| Environment mismatch | Dev vs prod | Different configs |

---

## 📊 Verification Checklist

- [ ] Environment variables loaded
- [ ] Missing required config fails fast
- [ ] Default values work
- [ ] Feature flags control behavior
- [ ] Configuration validated
- [ ] Docker Compose config works
- [ ] Runtime reload works (if implemented)

---

## 🐛 Debugging Tips

### Check Environment Variables
```bash
# In container
docker exec -it <container> env

# In process
ps aux | grep node
# Check environment
```

### Validate Configuration
```bash
# Check config at startup
npm run dev:product
# Look for config validation logs
```

### Test Feature Flags
```bash
# Toggle feature flag
export ENABLE_NEW_CHECKOUT=true
npm run dev:order
# Test behavior change
```

---

## 📊 Metrics to Track (Interview Gold)

- **`config_version`**: Current config version
- **`feature_flag_usage`**: Feature flag usage counts
- **`config_reload_count`**: Number of config reloads
- **`config_validation_errors`**: Validation failures

---

## 📝 Code References

- **Environment config**: `services/*/src/server.ts`
- **Docker Compose**: `docker-compose.yml`
- **Feature flags**: To be implemented

---

## 💡 Implementation Example

```typescript
// libs/config/config.ts
export const config = {
  rateLimit: Number(process.env.RATE_LIMIT) || 100,
  timeoutMs: Number(process.env.TIMEOUT_MS) || 2000,
  databaseUrl: process.env.DATABASE_URL || (() => {
    throw new Error('DATABASE_URL is required');
  })(),
  enableNewCheckout: process.env.ENABLE_NEW_CHECKOUT === 'true'
};

// Validation
if (config.rateLimit <= 0) {
  throw new Error('RATE_LIMIT must be positive');
}
```

---

**Next**: Test Data Consistency Models (file 31)

