-- 003: categories, each owned by exactly one user (defaults are copied at registration)

CREATE TABLE categories (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     BIGINT       NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name        VARCHAR(50)  NOT NULL,
  type        VARCHAR(10)  NOT NULL,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),

  CONSTRAINT categories_type_chk        CHECK (type IN ('income', 'expense')),
  CONSTRAINT categories_name_not_blank  CHECK (length(btrim(name)) > 0),

  -- Target for composite FKs: (id, user_id, type) lets transactions and budgets
  -- prove that the category is the same user's AND of the right type.
  CONSTRAINT categories_id_user_type_key UNIQUE (id, user_id, type)
);

-- "Food" can exist once as expense per user (an income "Food" would be odd but harmless).
CREATE UNIQUE INDEX categories_user_name_type_uq ON categories (user_id, lower(name), type);

CREATE TRIGGER categories_set_updated_at
  BEFORE UPDATE ON categories
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
