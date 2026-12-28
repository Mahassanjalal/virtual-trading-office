-- VTO 0009: enforce supported paper order lifecycle semantics.
ALTER TABLE vto_orders ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE vto_orders ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;
CREATE INDEX IF NOT EXISTS vto_orders_open_lifecycle_idx
  ON vto_orders(account_id, status, created_at)
  WHERE status IN ('PENDING','PARTIALLY_FILLED');
