-- 005_shipments.sql
-- Shipments reported by shipping_provider.

CREATE TABLE shipments (
  id                   BIGSERIAL PRIMARY KEY,
  order_id             BIGINT      NOT NULL REFERENCES orders (id),
  provider_shipment_id TEXT        NOT NULL,
  -- express_courier | standard_courier | same_day_courier
  courier              TEXT,
  tracking_no          TEXT,
  -- created | delivered | returned
  status               TEXT        NOT NULL,
  shipped_at           TIMESTAMPTZ,
  delivered_at         TIMESTAMPTZ,
  returned_at          TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_shipments_order_id ON shipments (order_id);
CREATE INDEX idx_shipments_provider_shipment_id ON shipments (provider_shipment_id);
