-- db/migrations/007_protections.sql: Task 1 database rules (C1-C6).

-- C1 rule:
create unique index uq_pay_captured on payments (provider_invoice_id) where status ='captured';
-- C2 rule:
create unique index uq_event on webhook_events (source, event_id);
-- C3 rule: an order can't be 'paid' while underpaid
create function chk_paid() returns trigger language plpgsql as $$
begin
  if new.status = 'paid' and (select coalesce(sum(amount),0) from payments where order_id = new.id and status='captured') <new.total_amount then
    raise exception 'order % is underpaid', new.order_no;
  end if;
  return new;
end $$;

create trigger trg_paid before update of status on orders
for each row execute function chk_paid();

-- C4 rule: status only moves along allowed changes
create table order_status_transitions (from_status text, to_status text, primary key (from_status, to_status));
insert into order_status_transitions values
  ('pending', 'paid'), ('pending', 'expired'), ('expired', 'paid'),
  ('paid', 'shipped'), ('paid', 'refunded'),
  ('shipped', 'delivered'), ('shipped', 'returned'), ('shipped', 'refunded'),
  ('delivered', 'returned'), ('delivered', 'refunded'),
  ('pending','payment_review'),('payment_review','paid');

create function chk_move() returns trigger language plpgsql as $$
begin
  if new.status <> old.status and not exists (select 1 from order_status_transitions
      where from_status = old.status and to_status = new.status) then
    raise exception 'order % cannot move from % to %', old.order_no, old.status, new.status;
  end if;
  return new;
end $$;

create trigger trg_move before update of status on orders
for each row execute function chk_move();

-- C5 rule: one row per courier reference, never back to 'created'
create unique index uq_shipment on shipments (provider_shipment_id);

create function chk_ship() returns trigger language plpgsql as $$
begin
  if old.status in ('delivered','returned') and new.status ='created' then
    raise exception 'shipment % cannot move back to created', old.provider_shipment_id;
  end if;
  return new;
end $$;

create trigger trg_ship before update of status on shipments
for each row execute function chk_ship();

-- C6 rule: the order follows its delivered shipment
create function sync_delivered() returns trigger language plpgsql as $$
begin
  if new.status = 'delivered' then
    update orders set status ='delivered' where id = new.order_id and status ='shipped';
  end if;
  return new;
end $$;

create trigger trg_sync after insert or update of status on shipments
for each row execute function sync_delivered();