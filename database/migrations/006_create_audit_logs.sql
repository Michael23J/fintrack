-- 006: audit log of security-relevant events (append-only from the app's point of view)

CREATE TABLE audit_logs (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- NULL for events with no known user (failed login for an unknown email),
  -- and after the user deletes their account (log kept, link removed).
  user_id      BIGINT        NULL REFERENCES users (id) ON DELETE SET NULL,
  action       VARCHAR(50)   NOT NULL,
  entity_type  VARCHAR(30)   NULL,
  entity_id    BIGINT        NULL,
  ip_address   INET          NULL,
  user_agent   VARCHAR(255)  NULL,
  -- Small structured extras. Never passwords, hashes or session IDs.
  details      JSONB         NULL,
  created_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),

  CONSTRAINT audit_logs_action_chk CHECK (action IN (
    'auth.register', 'auth.login_success', 'auth.login_failure', 'auth.logout',
    'user.password_change', 'user.profile_update', 'user.delete',
    'account.delete', 'transaction.delete', 'budget.delete', 'category.delete'
  ))
);

CREATE INDEX audit_logs_user_created_idx ON audit_logs (user_id, created_at DESC);
