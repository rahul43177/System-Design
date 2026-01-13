# Environment Setup

## Quick Setup

1. **Copy the example file**:
   ```bash
   cp .env.example .env
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Edit `.env` file** with your configuration values

4. **Start services** - configuration loads automatically from `.env`

## What's in .env.example?

The `.env.example` file contains all configuration variables with default values:

- Database settings (PostgreSQL)
- Redis settings
- RabbitMQ settings
- Rate limiting configuration
- Timeout settings
- Circuit breaker configuration
- Feature flags
- Service ports
- JWT secret

## Important Notes

- ✅ `.env.example` is safe to commit (template file)
- ❌ `.env` should NOT be committed (contains actual secrets)
- 🔒 Change `JWT_SECRET` in production
- 📝 Edit `.env` file to customize configuration

## Documentation

See `docs/design/CONFIG_SETUP.md` for detailed configuration guide.
