-- VTO 0008: session hardening and account-scoped auth indexes.
ALTER TABLE vto_users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS vto_sessions_live_token_idx
  ON vto_sessions(token_hash, expires_at) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS vto_users_active_email_idx
  ON vto_users(account_id, lower(email)) WHERE is_active = TRUE;
