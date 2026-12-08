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
