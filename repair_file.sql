-- repair_file.sql: Task 1 checks and cleans.
-- ===== Safety net =====
create table backup_payments as select * from payments;
create table backup_orders as select * from orders;
create table backup_shipments as select * from shipments;
create table backup_webhook_events as select * from webhook_events;
create table finance_exceptions (order_id bigint primary key references orders, missing bigint, reason text);
create table support_followups (order_id bigint primary key references orders, reason text);

-- ===== Case 1: duplicate captured payments =====
-- C1 check
select provider_invoice_id, count(*), min(amount) = max(amount) as same_amount
from payments where status = 'captured'
group by 1 having count(*) > 1;

-- C1 clean: keep the oldest identical copy
delete from payments p using payments k
where p.status = 'captured' and k.status = 'captured'
and p.provider_invoice_id = k.provider_invoice_id and p.amount = k.amount
and (k.created_at, k.id) < (p.created_at,p.id);
-- ===== Case 2: duplicate messages =====
-- C2 check
select source, event_id, count(*), count(processed_at) as processed, max(received_at) - min(received_at) as gap
from webhook_events
group by 1, 2 having count(*) > 1;

-- C2 clean: keep the first copy that arrived
delete from webhook_events e using webhook_events k
where e.source = k.source and e.event_id = k.event_id
and (k.received_at,k.id) < (e.received_at,e.id);
-- ===== Case 3: amount differs from the order total =====
-- C3 check
create temp table underpaid as
select o.id, o.order_no, o.status, o.total_amount - coalesce(sum(p.amount), 0) as missing
from orders o left join payments p on p.order_id = o.id and p.status = 'captured'
where o.status in ('paid', 'shipped', 'delivered')
group by o.id having coalesce(sum(p.amount), 0) <> o.total_amount;

select * from underpaid order by status;

-- C3 clean: shipped -> finance list, still paid -> payment_review
insert into finance_exceptions
select id, missing, 'underpaid, already shipped' from underpaid
where missing > 0  and status <> 'paid';


update orders set status = 'payment_review'
where id  in (select id from underpaid where missing > 0 and status ='paid');

-- ===== Case 4: refund arrived before the payment =====
-- C4 check
create temp table refund_first as
select o.id, o.order_no, w.received_at as refund_at, p.paid_at,
  exists (select 1 from stock_movements s where s.order_id = o.id and s.reason = 'restock_refund') as stock_back
from orders o
join webhook_events w on w.event_type = 'payment.refunded' and w.payload -> 'data' ->> 'external_id' = o.order_no
left join payments p on p.order_id = o.id and p.status = 'captured'
where o.status = 'paid';

select * from refund_first;

-- C4 clean: stock back -> refunded, stock not back -> customer service
update orders set status = 'refunded'
where id in (select id from refund_first where stock_back);
update payments set status = 'refunded', refunded_at = now()
where status = 'captured' and order_id in (select id from refund_first where stock_back);

update orders set status = 'needs_customer_service'
where id in (select id from refund_first where not stock_back);
insert into support_followups
select distinct id, 'refund before payment, stock not returned' from refund_first where not stock_back;

-- ===== Case 5: duplicate or backward shipments =====
-- C5 check
select provider_shipment_id, count(*) from shipments group by 1 having count(*) > 1;

select id, order_id, status, delivered_at from shipments
where delivered_at is not null and status = 'created';

-- C5 clean: keep the row with a delivery time, then move backward rows forward
delete from shipments where id in (
  select id from (
    select id, row_number() over (partition by provider_shipment_id order by delivered_at desc nulls last, id) as rn
    from shipments) d
  where rn > 1);

update shipments set status = 'delivered'
where delivered_at is not null and status ='created';

-- ===== Case 6: order behind its shipment =====
-- C6 check
select o.order_no, s.provider_shipment_id from orders o join shipments s on s.order_id = o.id
where o.status = 'shipped' and s.status = 'delivered';

-- C6 clean
update orders o set status = 'delivered' from shipments s
where s.order_id = o.id and s.status = 'delivered' and o.status = 'shipped';