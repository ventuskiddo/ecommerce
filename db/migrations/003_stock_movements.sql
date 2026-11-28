-- 003_stock_movements.sql
-- Append-only stock ledger. products.stock is a cached snapshot of SUM(delta).

CREATE TABLE stock_movements (
  id         BIGSERIAL PRIMARY KEY,
  product_id BIGINT      NOT NULL REFERENCES products (id),
  order_id   BIGINT      REFERENCES orders (id),
  delta      INT         NOT NULL,
  -- initial | historical_supply | reserve | release | restock_refund
  -- | restock_return | reconciliation_adjustment
  reason     TEXT        NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
