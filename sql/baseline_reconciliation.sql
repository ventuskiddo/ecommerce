-- =============================================================================
-- baseline_reconciliation.sql
-- Operations dashboard and daily reconciliation queries (current production versions).
-- Run with EXPLAIN (ANALYZE, BUFFERS) in DataGrip to profile.
-- =============================================================================

-- Reconciliation days are defined in UTC.
SET TIME ZONE 'UTC';

-- Q1: Webhook backlog — newest unprocessed / ignored provider events
SELECT id, source, event_id, event_type, received_at
FROM webhook_events
WHERE processed_at IS NULL
ORDER BY received_at DESC
LIMIT 100;

-- Q2: Order listing — GET /api/orders?status=paid&limit=50
SELECT id, order_no, customer_id, status, total_amount, created_at
FROM orders
WHERE status = 'paid'
ORDER BY created_at DESC
LIMIT 50 OFFSET 0;

-- Q3: Full-catalog stock ledger audit (cached stock vs. ledger)
SELECT p.id, p.sku, p.stock,
       (SELECT COALESCE(SUM(sm.delta), 0)
        FROM stock_movements sm
        WHERE sm.product_id = p.id) AS ledger_stock
FROM products p;

-- Q4: Daily 3-way reconciliation — orders vs. payments vs. stock/shipments
SELECT o.order_no,
       o.status,
       o.total_amount,
       (SELECT COALESCE(SUM(p.amount), 0) FROM payments p
         WHERE p.order_id = o.id AND p.status = 'captured')                   AS captured_amount,
       (SELECT COUNT(*) FROM payments p WHERE p.order_id = o.id)              AS payment_rows,
       (SELECT COALESCE(SUM(sm.delta), 0) FROM stock_movements sm
         WHERE sm.order_id = o.id)                                            AS net_stock_delta,
       (SELECT COUNT(*) FROM shipments s WHERE s.order_id = o.id)             AS shipment_rows,
       (SELECT string_agg(DISTINCT s.status, ',' ORDER BY s.status) FROM shipments s
         WHERE s.order_id = o.id)                                             AS shipment_statuses,
       (SELECT COUNT(*) FROM webhook_events we
         WHERE we.payload->'data'->>'external_id' = o.order_no
            OR we.payload->'data'->>'order_no' = o.order_no)                  AS webhook_events,
       CASE
         WHEN o.status IN ('paid', 'shipped', 'delivered')
              AND (SELECT COALESCE(SUM(p.amount), 0) FROM payments p
                    WHERE p.order_id = o.id AND p.status = 'captured') <> o.total_amount
           THEN 'payment_mismatch'
         WHEN o.status IN ('paid', 'shipped', 'delivered')
              AND (SELECT COALESCE(SUM(sm.delta), 0) FROM stock_movements sm
                    WHERE sm.order_id = o.id) >= 0
           THEN 'stock_not_reserved'
         WHEN o.status = 'shipped'
              AND EXISTS (SELECT 1 FROM shipments s
                           WHERE s.order_id = o.id AND s.status = 'delivered')
           THEN 'status_lag'
         ELSE 'ok'
       END                                                                    AS recon_status
FROM orders o
WHERE DATE(o.created_at) = DATE '2026-09-01'
ORDER BY o.order_no;

-- Q4 checksum: capture before tuning, must match exactly after tuning
SELECT COUNT(*)                                   AS row_count,
       SUM(total_amount)                          AS sum_total,
       SUM(captured_amount)                       AS sum_captured,
       md5(string_agg(q4::text, '|' ORDER BY order_no)) AS output_md5
FROM (
  SELECT o.order_no,
         o.status,
         o.total_amount,
         (SELECT COALESCE(SUM(p.amount), 0) FROM payments p
           WHERE p.order_id = o.id AND p.status = 'captured')                 AS captured_amount,
         (SELECT COUNT(*) FROM payments p WHERE p.order_id = o.id)            AS payment_rows,
         (SELECT COALESCE(SUM(sm.delta), 0) FROM stock_movements sm
           WHERE sm.order_id = o.id)                                          AS net_stock_delta,
         (SELECT COUNT(*) FROM shipments s WHERE s.order_id = o.id)           AS shipment_rows,
         (SELECT string_agg(DISTINCT s.status, ',' ORDER BY s.status) FROM shipments s
           WHERE s.order_id = o.id)                                           AS shipment_statuses,
         (SELECT COUNT(*) FROM webhook_events we
           WHERE we.payload->'data'->>'external_id' = o.order_no
              OR we.payload->'data'->>'order_no' = o.order_no)                AS webhook_events
  FROM orders o
  WHERE DATE(o.created_at) = DATE '2026-09-01'
) q4;
