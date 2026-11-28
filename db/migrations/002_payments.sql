-- 002_payments.sql
-- One row per captured payment reported by payment_gateway.

CREATE TABLE payments (
  id                  BIGSERIAL PRIMARY KEY,
  order_id            BIGINT      NOT NULL REFERENCES orders (id),
  provider            TEXT        NOT NULL DEFAULT 'payment_gateway',
  provider_invoice_id TEXT        NOT NULL,
  provider_payment_id TEXT,
  amount              BIGINT      NOT NULL,
  -- captured | refunded
  status              TEXT        NOT NULL,
  paid_at             TIMESTAMPTZ,
  refunded_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_payments_order_id ON payments (order_id);
CREATE INDEX idx_payments_provider_invoice_id ON payments (provider_invoice_id);
