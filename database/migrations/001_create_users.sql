-- 001: users + shared updated_at trigger function

-- Keeps updated_at correct no matter which code path changes a row.
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TABLE users (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email          VARCHAR(254) NOT NULL,
  full_name      VARCHAR(100) NOT NULL,
  password_hash  VARCHAR(100) NOT NULL,
  base_currency  CHAR(3)      NOT NULL DEFAULT 'UZS',
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),

  -- The app lower-cases emails; the DB refuses anything else, so uniqueness is case-insensitive.
  CONSTRAINT users_email_lowercase_chk   CHECK (email = lower(email)),
  CONSTRAINT users_email_format_chk      CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  CONSTRAINT users_full_name_not_blank   CHECK (length(btrim(full_name)) > 0),
  CONSTRAINT users_base_currency_chk     CHECK (base_currency ~ '^[A-Z]{3}$'),
  CONSTRAINT users_email_key             UNIQUE (email)
);

CREATE TRIGGER users_set_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
