-- 006_orders_status_index.sql
-- Speeds up the ops dashboard filter on GET /api/orders?status=...

CREATE INDEX idx_orders_status ON orders (status);
