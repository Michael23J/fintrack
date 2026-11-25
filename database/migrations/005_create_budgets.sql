-- 005: monthly budgets per expense category

CREATE TABLE budgets (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id        BIGINT        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  category_id    BIGINT        NOT NULL,
  -- Fixed to 'expense' so the composite FK below can check the category's type.
  category_type  VARCHAR(10)   NOT NULL DEFAULT 'expense',
  -- Always the first day of the month, e.g. 2026-12-01 means "December 2026".
  month          DATE          NOT NULL,
  amount_limit   NUMERIC(14,2) NOT NULL,
  -- Stored explicitly so changing the profile's base currency doesn't silently
  -- change the meaning of an existing budget.
  currency       CHAR(3)       NOT NULL,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ   NOT NULL DEFAULT now(),

  CONSTRAINT budgets_category_type_chk  CHECK (category_type = 'expense'),
  CONSTRAINT budgets_month_first_day    CHECK (month = date_trunc('month', month)::date),
  CONSTRAINT budgets_limit_positive     CHECK (amount_limit > 0),
  CONSTRAINT budgets_currency_chk       CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT budgets_user_category_month_key UNIQUE (user_id, category_id, month),

  CONSTRAINT budgets_category_fk
    FOREIGN KEY (category_id, user_id, category_type)
    REFERENCES categories (id, user_id, type)
    ON DELETE CASCADE   -- a budget has no meaning without its category
);

CREATE INDEX budgets_category_idx ON budgets (category_id);

CREATE TRIGGER budgets_set_updated_at
  BEFORE UPDATE ON budgets
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
