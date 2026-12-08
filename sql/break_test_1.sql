-- break_tests.sql: one test per rule. Tx: Manual.

-- Break test C1: a second captured copy of the same invoice (expect: duplicate key ... uq_pay_captured)
insert into payments (order_id, provider_invoice_id, amount, status)
select order_id, provider_invoice_id, amount, status from payments where status = 'captured' limit 1;

-- Break test C2: the same provider message saved again (expect: duplicate key ... uq_event)
insert into webhook_events (source, payload, event_id, event_type)
select source, payload, event_id, event_type from webhook_events limit 1;

-- Break test C3: underpaid orders marked paid (expect: order ... is underpaid)
update orders set status = 'paid' where status = 'payment_review' or id in (select order_id from finance_exceptions);

-- Break test C4: refunded orders set back to paid (expect: order ... cannot move from refunded to paid)
update orders set status = 'paid' where status = 'refunded';

-- Break test C5: delivered shipments sent back to created (expect: shipment ... cannot move back to created)
update shipments set status = 'created' where status = 'delivered';

-- Break test C6: deliver shipments of orders still at 'shipped', then look at those orders (expect: no error, orders say 'delivered')
update shipments set status = 'delivered', delivered_at = now()
where status <> 'delivered' and order_id in (select id from orders where status = 'shipped')
returning order_id;

select o.order_no, o.status from orders o join shipments s on s.order_id = o.id where s.delivered_at = now();