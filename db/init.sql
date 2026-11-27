-- Shared by both versions of the API, so the comparison is about code, not schema.

CREATE TABLE products (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents > 0),
  stock       INTEGER NOT NULL CHECK (stock >= 0)
);

CREATE TABLE orders (
  id          TEXT PRIMARY KEY,
  product_id  TEXT NOT NULL REFERENCES products (id),
  quantity    INTEGER NOT NULL CHECK (quantity > 0),
  total_cents INTEGER NOT NULL,
  charge_id   TEXT NOT NULL,
  carrier     TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO products (id, name, price_cents, stock) VALUES
  ('keyboard', 'Mechanical Keyboard', 14900, 25),
  ('mouse',    'Wireless Mouse',       4900, 50),
  ('monitor',  '4K Monitor',          39900,  2);
