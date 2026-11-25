-- 004: transactions (income/expense entries)

CREATE TABLE transactions (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      BIGINT        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  account_id   BIGINT        NOT NULL,
  category_id  BIGINT        NOT NULL,
  type         VARCHAR(10)   NOT NULL,
  -- Always positive; "type" decides whether it adds to or subtracts from the balance.
  amount       NUMERIC(14,2) NOT NULL,
  occurred_on  DATE          NOT NULL,
  description  VARCHAR(255)  NULL,
  created_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),

  CONSTRAINT transactions_type_chk      CHECK (type IN ('income', 'expense')),
  CONSTRAINT transactions_amount_chk    CHECK (amount > 0),
  -- Upper bound (not too far in the future) is checked in the API, because a CHECK
  -- using now() would make old rows "invalid" depending on when you look.
  CONSTRAINT transactions_date_min_chk  CHECK (occurred_on >= DATE '2000-01-01'),

  -- Ownership enforced by the database, not only by application code:
  -- the account must belong to the same user...
  CONSTRAINT transactions_account_fk
    FOREIGN KEY (account_id, user_id) REFERENCES accounts (id, user_id),
  -- ...and the category must belong to the same user AND have the same type.
  CONSTRAINT transactions_category_fk
    FOREIGN KEY (category_id, user_id, type) REFERENCES categories (id, user_id, type)
  -- Both use the default NO ACTION: you cannot delete an account/category that has
  -- transactions, but deleting a user (which cascades to everything) still works,
  -- because NO ACTION is checked at the end of the statement, after the cascade.
);

-- Main list query: "my transactions, newest first" (+ date-range filters, budgets, analytics).
CREATE INDEX transactions_user_date_idx     ON transactions (user_id, occurred_on DESC, id DESC);
-- Balance per account + fast FK checks when an account is deleted.
CREATE INDEX transactions_account_idx       ON transactions (account_id);
-- "Is this category in use?" + FK checks when a category is deleted.
CREATE INDEX transactions_category_idx      ON transactions (category_id);

CREATE TRIGGER transactions_set_updated_at
  BEFORE UPDATE ON transactions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
