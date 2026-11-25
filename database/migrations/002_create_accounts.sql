-- 002: accounts (cash, cards, bank, savings...) owned by one user

CREATE TABLE accounts (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id          BIGINT        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name             VARCHAR(60)   NOT NULL,
  type             VARCHAR(20)   NOT NULL,
  currency         CHAR(3)       NOT NULL,
  -- May be negative (e.g. a credit card that starts in debt).
  opening_balance  NUMERIC(14,2) NOT NULL DEFAULT 0,
  archived_at      TIMESTAMPTZ   NULL,
  created_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),

  CONSTRAINT accounts_type_chk        CHECK (type IN ('cash', 'bank', 'card', 'savings', 'other')),
  CONSTRAINT accounts_currency_chk    CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT accounts_name_not_blank  CHECK (length(btrim(name)) > 0),

  -- Target for the composite foreign key in transactions:
  -- lets the database itself guarantee a transaction's account belongs to the same user.
  CONSTRAINT accounts_id_user_key UNIQUE (id, user_id)
);

-- One user cannot have two accounts called "Cash" / "cash". Also serves "list my accounts".
CREATE UNIQUE INDEX accounts_user_name_uq ON accounts (user_id, lower(name));

CREATE TRIGGER accounts_set_updated_at
  BEFORE UPDATE ON accounts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
