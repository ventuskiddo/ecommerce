-- =============================================================================
-- baseline_section8_checks.sql
-- Forensic integrity checks C1–C9 (BRD Section 8).
-- Each detail query returns the offending rows; 0 rows = check passes.
-- The summary query at the bottom returns one row per check with its count.
-- =============================================================================

-- C1: Orders with more than one captured payment
SELECT o.order_no, o.status, o.total_amount,
       COUNT(p.id)   AS captured_count,
       SUM(p.amount) AS total_captured
FROM orders o
JOIN payments p ON p.order_id = o.id AND p.status = 'captured'
GROUP BY o.id
HAVING COUNT(p.id) > 1;

-- C2: Same provider event processed more than once
SELECT source, event_id, event_type, COUNT(*) AS times_processed,
       MIN(received_at) AS first_seen, MAX(received_at) AS last_seen
FROM webhook_events
WHERE processed_at IS NOT NULL
GROUP BY source, event_id, event_type
HAVING COUNT(*) > 1;

-- C3: Paid (or later) orders whose captured payments don't add up to the order total
SELECT o.order_no, o.status, o.total_amount,
       COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'captured'), 0) AS captured_sum,
       o.total_amount - COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'captured'), 0) AS shortfall
FROM orders o
LEFT JOIN payments p ON p.order_id = o.id
WHERE o.status IN ('paid', 'shipped', 'delivered')
GROUP BY o.id
HAVING COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'captured'), 0) <> o.total_amount;

-- C4: Orders in 'paid' that were already restocked for a refund / received a refund event
SELECT o.order_no, o.status,
       COUNT(DISTINCT sm.id) FILTER (WHERE sm.reason = 'restock_refund')     AS refund_restocks,
       COUNT(DISTINCT we.id) FILTER (WHERE we.event_type = 'payment.refunded') AS refund_events
FROM orders o
LEFT JOIN stock_movements sm ON sm.order_id = o.id
LEFT JOIN webhook_events we ON we.payload->'data'->>'external_id' = o.order_no
WHERE o.status = 'paid'
GROUP BY o.id
HAVING COUNT(DISTINCT sm.id) FILTER (WHERE sm.reason = 'restock_refund') > 0
    OR COUNT(DISTINCT we.id) FILTER (WHERE we.event_type = 'payment.refunded') > 0;

-- C5a: Duplicate shipments for one provider_shipment_id
SELECT provider_shipment_id, COUNT(*) AS row_count
FROM shipments
GROUP BY provider_shipment_id
HAVING COUNT(*) > 1;

-- C5b: Shipments regressed to 'created' after delivery
SELECT s.id, o.order_no, s.provider_shipment_id, s.status, s.shipped_at, s.delivered_at
FROM shipments s
JOIN orders o ON o.id = s.order_id
WHERE s.delivered_at IS NOT NULL AND s.status = 'created';

-- C6: Orders still 'shipped' while their shipment is 'delivered'
SELECT s.id, o.order_no, o.status AS order_status, s.status AS shipment_status,
       s.shipped_at, s.delivered_at
FROM shipments s
JOIN orders o ON o.id = s.order_id
WHERE s.status = 'delivered' AND o.status = 'shipped';

-- C7: Cached products.stock vs. the stock_movements ledger
SELECT p.id, p.sku, p.name, p.stock AS cached_stock,
       COALESCE(SUM(sm.delta), 0)           AS ledger_stock,
       p.stock - COALESCE(SUM(sm.delta), 0) AS drift
FROM products p
LEFT JOIN stock_movements sm ON sm.product_id = p.id
GROUP BY p.id
HAVING p.stock <> COALESCE(SUM(sm.delta), 0)
ORDER BY ABS(p.stock - COALESCE(SUM(sm.delta), 0)) DESC;

-- C8: Negative stock
SELECT id, sku, name, stock
FROM products
WHERE stock < 0;

-- C9: Expired orders holding a captured payment, or paid/shipped/delivered
--     orders whose stock is not (net) reserved
WITH order_net AS (
  SELECT order_id, SUM(delta) AS net_stock_delta
  FROM stock_movements
  WHERE order_id IS NOT NULL
  GROUP BY order_id
), order_captured AS (
  SELECT order_id, COUNT(*) AS captured_payments
  FROM payments
  WHERE status = 'captured'
  GROUP BY order_id
)
SELECT o.order_no, o.status,
       COALESCE(c.captured_payments, 0) AS captured_payments,
       COALESCE(n.net_stock_delta, 0)   AS net_stock_delta
FROM orders o
LEFT JOIN order_net n      ON n.order_id = o.id
LEFT JOIN order_captured c ON c.order_id = o.id
WHERE (o.status = 'expired' AND COALESCE(c.captured_payments, 0) > 0)
   OR (o.status IN ('paid', 'shipped', 'delivered') AND COALESCE(n.net_stock_delta, 0) >= 0);

-- =============================================================================
-- Summary: one row per check (0 = pass)
-- =============================================================================
WITH
c1 AS (
  SELECT COUNT(*) AS n FROM (
    SELECT p.order_id FROM payments p WHERE p.status = 'captured'
    GROUP BY p.order_id HAVING COUNT(*) > 1) x),
c2 AS (
  SELECT COUNT(*) AS n FROM (
    SELECT 1 FROM webhook_events WHERE processed_at IS NOT NULL
    GROUP BY source, event_id, event_type HAVING COUNT(*) > 1) x),
c3 AS (
  SELECT COUNT(*) AS n FROM (
    SELECT o.id FROM orders o LEFT JOIN payments p ON p.order_id = o.id
    WHERE o.status IN ('paid', 'shipped', 'delivered')
    GROUP BY o.id
    HAVING COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'captured'), 0) <> o.total_amount) x),
c4 AS (
  SELECT COUNT(*) AS n FROM orders o
  WHERE o.status = 'paid'
    AND (o.id IN (SELECT order_id FROM stock_movements WHERE reason = 'restock_refund')
      OR o.order_no IN (SELECT payload->'data'->>'external_id' FROM webhook_events
                        WHERE event_type = 'payment.refunded'))),
c5 AS (
  SELECT (SELECT COUNT(*) FROM (SELECT 1 FROM shipments GROUP BY provider_shipment_id HAVING COUNT(*) > 1) d)
       + (SELECT COUNT(*) FROM shipments WHERE delivered_at IS NOT NULL AND status = 'created') AS n),
c6 AS (
  SELECT COUNT(*) AS n FROM shipments s JOIN orders o ON o.id = s.order_id
  WHERE s.status = 'delivered' AND o.status = 'shipped'),
c7 AS (
  SELECT COUNT(*) AS n FROM (
    SELECT p.id FROM products p LEFT JOIN stock_movements sm ON sm.product_id = p.id
    GROUP BY p.id HAVING p.stock <> COALESCE(SUM(sm.delta), 0)) x),
c8 AS (
  SELECT COUNT(*) AS n FROM products WHERE stock < 0),
order_net AS (
  SELECT order_id, SUM(delta) AS net FROM stock_movements
  WHERE order_id IS NOT NULL GROUP BY order_id),
order_captured AS (
  SELECT DISTINCT order_id FROM payments WHERE status = 'captured'),
c9 AS (
  SELECT COUNT(*) AS n FROM orders o
  LEFT JOIN order_net net ON net.order_id = o.id
  WHERE (o.status = 'expired' AND o.id IN (SELECT order_id FROM order_captured))
     OR (o.status IN ('paid', 'shipped', 'delivered') AND COALESCE(net.net, 0) >= 0))
SELECT 'C1' AS check_no, 'Multiple captured payments per order' AS description, n FROM c1
UNION ALL SELECT 'C2', 'Webhook event processed more than once', n FROM c2
UNION ALL SELECT 'C3', 'Captured amount <> order total on paid+ orders', n FROM c3
UNION ALL SELECT 'C4', 'Paid order already refunded/restocked', n FROM c4
UNION ALL SELECT 'C5', 'Duplicate or regressed shipments', n FROM c5
UNION ALL SELECT 'C6', 'Order shipped while shipment delivered', n FROM c6
UNION ALL SELECT 'C7', 'products.stock <> ledger', n FROM c7
UNION ALL SELECT 'C8', 'Negative stock', n FROM c8
UNION ALL SELECT 'C9', 'Stale expiry / late pay stock leak', n FROM c9
ORDER BY check_no;
