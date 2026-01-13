#!/bin/sh
set -ex

echo "=== DEBUG INFO ==="
echo "DATABASE_URL=$DATABASE_URL"
echo "psql path: $(which psql)"
echo "=================="

echo "Waiting for Postgres at postgres:5432..."
until pg_isready -h postgres -p 5432 -U postgres; do
  sleep 2
done

echo "Postgres is ready. Running migrations..."

psql "$DATABASE_URL" -f /migrations/001_init_schema.sql

echo "Running seeds..."

# Run seed files in order
for seed_file in /seeds/*.sql; do
  if [ -f "$seed_file" ]; then
    echo "Running seed: $seed_file"
    psql "$DATABASE_URL" -f "$seed_file"
  fi
done

echo "Done"
