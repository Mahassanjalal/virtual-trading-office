-- VTO 0011: bind every authenticated session to an explicit account membership.
-- Account switching is not exposed until all trading services accept account scope.
ALTER TABLE vto_sessions
  ADD COLUMN IF NOT EXISTS active_account_id TEXT REFERENCES vto_accounts(account_id);

UPDATE vto_sessions s
SET active_account_id = u.account_id
FROM vto_users u
WHERE u.user_id = s.user_id AND s.active_account_id IS NULL;

ALTER TABLE vto_sessions
  ALTER COLUMN active_account_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS vto_sessions_account_user_idx
  ON vto_sessions(active_account_id, user_id, expires_at);

-- Backfill membership rows for accounts/users created after migration 0010.
INSERT INTO vto_account_memberships(account_id,user_id,role)
SELECT account_id,user_id,role FROM vto_users
ON CONFLICT(account_id,user_id) DO UPDATE SET role=EXCLUDED.role;
