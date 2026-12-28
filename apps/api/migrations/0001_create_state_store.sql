-- VTO 0001: minimal JSONB snapshot store for local single-instance persistence.
-- A later migration will normalize trading entities and add transactional execution records.
CREATE TABLE IF NOT EXISTS vto_state (
  state_key TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
