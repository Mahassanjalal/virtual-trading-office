-- VTO 0013: one credential identity may be a member of multiple paper accounts.
-- Memberships, rather than duplicate per-account user rows, represent account access.
CREATE UNIQUE INDEX IF NOT EXISTS vto_users_email_global_uq
  ON vto_users (LOWER(email));
