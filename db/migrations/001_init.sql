-- 001_init.sql
-- Core catalog and order tables. All money is BIGINT IDR (no decimals).

CREATE TABLE customers (
  id         BIGSERIAL PRIMARY KEY,
  full_name  TEXT        NOT NULL,
  email      TEXT        NOT NULL UNIQUE,
  city       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id         BIGSERIAL PRIMARY KEY,
  sku        TEXT        NOT NULL UNIQUE,
  name       TEXT        NOT NULL,
  price      BIGINT      NOT NULL CHECK (price >= 0),
  stock      INT         NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE SEQUENCE order_no_seq START WITH 1001;

CREATE TABLE orders (
  id           BIGSERIAL PRIMARY KEY,
  order_no     TEXT        NOT NULL UNIQUE
                 DEFAULT ('ORD-' || lpad(nextval('order_no_seq')::text, 6, '0')),
  customer_id  BIGINT      NOT NULL REFERENCES customers (id),
  -- pending | paid | expired | refunded | shipped | delivered | returned
  status       TEXT        NOT NULL DEFAULT 'pending',
  total_amount BIGINT      NOT NULL CHECK (total_amount >= 0),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE order_items (
  id         BIGSERIAL PRIMARY KEY,
  order_id   BIGINT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  product_id BIGINT NOT NULL REFERENCES products (id),
  qty        INT    NOT NULL CHECK (qty > 0),
  unit_price BIGINT NOT NULL CHECK (unit_price >= 0)
);

CREATE INDEX idx_order_items_order_id ON order_items (order_id);
