-- 008: rate-limit counters in PostgreSQL instead of the server's memory (ADR-012)

-- One row = one client's hit counter for one limiter in the current fixed window.
-- Because the counters live in the database, they survive a restart (or a free-plan spin-down)
-- and every running instance of the app sees the same numbers.
CREATE TABLE rate_limit_hits (
  key       VARCHAR(200) PRIMARY KEY,   -- "<app prefix>:<limiter>:<client IP or IPv6 /56 subnet>"
  hits      INTEGER      NOT NULL,
  reset_at  TIMESTAMPTZ  NOT NULL,      -- end of the current window; after it the count starts again
  CONSTRAINT rate_limit_hits_hits_chk CHECK (hits >= 0)
);
-- Lets the app delete expired rows (and with them the IP addresses) efficiently.
CREATE INDEX rate_limit_hits_reset_at_idx ON rate_limit_hits (reset_at);
