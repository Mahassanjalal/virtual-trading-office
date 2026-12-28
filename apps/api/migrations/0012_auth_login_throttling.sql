-- VTO 0012: database-backed login throttling shared across API instances.
CREATE TABLE IF NOT EXISTS vto_auth_login_attempts (
  identifier_hash CHAR(64) PRIMARY KEY,
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS vto_auth_login_attempts_updated_idx
  ON vto_auth_login_attempts(updated_at);
