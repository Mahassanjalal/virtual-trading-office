-- VTO 0007: normalized market history and append-only operational audit.
-- Existing order/account/proposal tables remain paper-account scoped.
CREATE TABLE IF NOT EXISTS vto_market_candles (
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  candle_at TIMESTAMPTZ NOT NULL,
  open NUMERIC(28,12) NOT NULL CHECK (open > 0),
  high NUMERIC(28,12) NOT NULL CHECK (high >= GREATEST(open, close)),
  low NUMERIC(28,12) NOT NULL CHECK (low > 0 AND low <= LEAST(open, close)),
  close NUMERIC(28,12) NOT NULL CHECK (close > 0),
  volume NUMERIC(28,12) NOT NULL DEFAULT 0 CHECK (volume >= 0),
  provider TEXT NOT NULL,
  ingested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(symbol, timeframe, candle_at)
);
CREATE INDEX IF NOT EXISTS vto_market_candles_range_idx
  ON vto_market_candles(symbol, timeframe, candle_at DESC);

CREATE TABLE IF NOT EXISTS vto_provider_health (
  provider TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('HEALTHY','DEGRADED','DOWN')),
  last_success_at TIMESTAMPTZ,
  last_error_at TIMESTAMPTZ,
  consecutive_failures INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
  last_error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION vto_reject_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'vto_audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS vto_audit_logs_no_update ON vto_audit_logs;
CREATE TRIGGER vto_audit_logs_no_update
  BEFORE UPDATE OR DELETE ON vto_audit_logs
  FOR EACH ROW EXECUTE FUNCTION vto_reject_audit_mutation();

CREATE INDEX IF NOT EXISTS vto_sessions_active_user_idx
  ON vto_sessions(user_id, expires_at) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS vto_orders_account_status_idx
  ON vto_orders(account_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS vto_order_fills_account_time_idx
  ON vto_order_fills(account_id, filled_at DESC);
