-- Indexes kept separate for clarity

CREATE INDEX IF NOT EXISTS outbox_unprocessed_idx
  ON outbox(processed_at)
  WHERE processed_at IS NULL;

CREATE INDEX IF NOT EXISTS event_store_aggregate_idx
  ON event_store(aggregate_type, aggregate_id, version);

-- Composite index for deterministic ordering (critical for pagination consistency)
-- This prevents pagination inconsistencies when multiple rows have the same created_at
CREATE INDEX IF NOT EXISTS idx_products_created_at_id 
  ON products(created_at DESC, id DESC);


