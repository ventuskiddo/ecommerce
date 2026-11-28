'use strict';

/**
 * Backfill ~100k clean, closed historical orders (2026-03-01 .. 2026-08-31) so the
 * database has realistic production volume before the live 2026-09-01 window.
 *
 * Every historical stock change is balanced by weekly `historical_supply` ledger rows,
 * so after this script products.stock and SUM(stock_movements.delta) still equal the
 * starting stock from scripts/seed.js.
 */

const { pool } = require('../src/db/pool');
const { createRng } = require('./lib/prng');
const { COURIERS, trackingNo } = require('./lib/catalog');
const { HISTORY_SEED, HISTORY_START, HISTORY_END } = require('./lib/seeds');

const ORDER_COUNT = Number(process.env.HISTORY_ORDERS || 100000);
const BATCH_SIZE = 10000;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

// Final status mix for closed historical orders.
const STATUS_MIX = [
  ['delivered', 0.60],
  ['paid', 0.20], // store pickup: paid and collected, never shipped
  ['expired', 0.13],
  ['refunded', 0.04],
  ['returned', 0.03],
];

const IGNORED_EVENT_RATE = 0.01;

function pickStatus(rng) {
  let roll = rng.next();
  for (const [status, weight] of STATUS_MIX) {
    if (roll < weight) return status;
    roll -= weight;
  }
  return STATUS_MIX[0][0];
}

function iso(ms) {
  return new Date(ms).toISOString();
}

function createBuffers() {
  return {
    orders: [],
    items: [],
    payments: [],
    shipments: [],
    movements: [],
    events: [],
  };
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

function sortedTimestamps(rng, count, startMs, endMs) {
  const stamps = new Array(count);
  for (let i = 0; i < count; i += 1) {
    stamps[i] = startMs + Math.floor(rng.next() * (endMs - startMs));
  }
  return stamps.sort((a, b) => a - b);
}

function makeEventFactory() {
  let n = 0;
  return function addEvent(buf, { source, type, data, at, processed = true }) {
    n += 1;
    const id = `evt_h${String(n).padStart(7, '0')}`;
    buf.events.push({
      source,
      eventId: id,
      eventType: type,
      payload: { id, type, created: iso(at), data },
      receivedAt: at,
      processedAt: processed ? at + 150 : null,
    });
  };
}

function generateOrder(rng, ctx, orderId, createdAt) {
  const { buf, products, customerCount, addEvent } = ctx;
  const orderNo = `ORD-${String(1000 + orderId).padStart(6, '0')}`;
  const status = pickStatus(rng);

  // Items (1-3 distinct regular products, qty 1-3)
  const lineProducts = rng.sample(products, rng.int(1, 3));
  const lines = lineProducts.map((p) => ({ product: p, qty: rng.int(1, 3) }));
  const total = lines.reduce((sum, l) => sum + l.qty * l.product.price, 0);

  for (const line of lines) {
    buf.items.push({ orderId, productId: line.product.id, qty: line.qty, unitPrice: line.product.price });
    buf.movements.push({ productId: line.product.id, orderId, delta: -line.qty, reason: 'reserve', at: createdAt });
  }

  const restock = (reason, at) => {
    for (const line of lines) {
      buf.movements.push({ productId: line.product.id, orderId, delta: line.qty, reason, at });
    }
  };

  const invoiceId = `inv_h${orderId}`;
  let updatedAt = createdAt;

  if (status === 'expired') {
    const expiredAt = createdAt + DAY;
    addEvent(buf, {
      source: 'payment', type: 'invoice.expired', at: expiredAt,
      data: { invoice_id: invoiceId, external_id: orderNo, expired_at: iso(expiredAt) },
    });
    restock('release', expiredAt);
    updatedAt = expiredAt;
  } else {
    const paidAt = createdAt + rng.int(5, 360) * MINUTE;
    const paymentId = `pay_h${orderId}`;
    addEvent(buf, {
      source: 'payment', type: 'invoice.paid', at: paidAt,
      data: { invoice_id: invoiceId, external_id: orderNo, payment_id: paymentId, amount: total, paid_at: iso(paidAt) },
    });
    const payment = {
      orderId, invoiceId, paymentId, amount: total, status: 'captured',
      paidAt, refundedAt: null, createdAt: paidAt,
    };
    buf.payments.push(payment);
    updatedAt = paidAt;

    if (status === 'refunded') {
      const refundedAt = paidAt + rng.int(1, 5) * DAY;
      payment.status = 'refunded';
      payment.refundedAt = refundedAt;
      addEvent(buf, {
        source: 'payment', type: 'payment.refunded', at: refundedAt,
        data: { invoice_id: invoiceId, external_id: orderNo, amount: total, refunded_at: iso(refundedAt) },
      });
      restock('restock_refund', refundedAt);
      updatedAt = refundedAt;
    }

    if (status === 'delivered' || status === 'returned') {
      const courier = rng.pick(COURIERS);
      const shipmentId = `shp_h${orderId}`;
      const tracking = trackingNo(courier, orderId);
      const shippedAt = paidAt + rng.int(12, 48) * HOUR;
      const deliveredAt = shippedAt + rng.int(1, 4) * DAY;
      const base = { order_no: orderNo, shipment_id: shipmentId, courier, tracking_no: tracking };

      addEvent(buf, { source: 'shipping', type: 'shipment.created', at: shippedAt, data: { ...base, occurred_at: iso(shippedAt) } });
      addEvent(buf, { source: 'shipping', type: 'shipment.delivered', at: deliveredAt, data: { ...base, occurred_at: iso(deliveredAt) } });

      const shipment = {
        orderId, shipmentId, courier, tracking, status: 'delivered',
        shippedAt, deliveredAt, returnedAt: null, createdAt: shippedAt, updatedAt: deliveredAt,
      };
      updatedAt = deliveredAt;

      if (status === 'returned') {
        const returnedAt = deliveredAt + rng.int(3, 7) * DAY;
        addEvent(buf, { source: 'shipping', type: 'shipment.returned', at: returnedAt, data: { ...base, occurred_at: iso(returnedAt) } });
        shipment.status = 'returned';
        shipment.returnedAt = returnedAt;
        shipment.updatedAt = returnedAt;
        restock('restock_return', returnedAt);
        updatedAt = returnedAt;
      }
      buf.shipments.push(shipment);
    }
  }

  // Occasional provider notifications we don't handle (kept, never processed).
  if (rng.chance(IGNORED_EVENT_RATE)) {
    const at = createdAt + rng.int(1, 120) * MINUTE;
    addEvent(buf, {
      source: 'payment', type: 'invoice.reminder_sent', at, processed: false,
      data: { invoice_id: invoiceId, external_id: orderNo },
    });
  }

  buf.orders.push({
    id: orderId,
    orderNo,
    customerId: rng.int(1, customerCount),
    status,
    total,
    createdAt,
    updatedAt,
  });
}

/**
 * One historical_supply row per product per week, equal and opposite to that
 * week's net historical movement, dated at the start of the week.
 */
function balanceWithSupply(buf, startMs) {
  const net = new Map();
  for (const m of buf.movements) {
    const week = Math.floor((m.at - startMs) / WEEK);
    const key = `${m.productId}:${week}`;
    net.set(key, (net.get(key) || 0) + m.delta);
  }
  const supply = [];
  for (const [key, delta] of net) {
    if (delta === 0) continue;
    const [productId, week] = key.split(':').map(Number);
    supply.push({ productId: Number(productId), orderId: null, delta: -delta, reason: 'historical_supply', at: startMs + week * WEEK });
  }
  supply.sort((a, b) => a.at - b.at || a.productId - b.productId);
  return supply;
}

// ---------------------------------------------------------------------------
// Bulk insert (unnest arrays, batched)
// ---------------------------------------------------------------------------

async function insertBatched(client, rows, sql, toColumns) {
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE);
    await client.query(sql, toColumns(batch));
  }
}

const col = (batch, fn) => batch.map(fn);
const ts = (ms) => (ms === null ? null : iso(ms));

async function insertAll(client, buf) {
  await insertBatched(client, buf.orders,
    `INSERT INTO orders (id, order_no, customer_id, status, total_amount, created_at, updated_at)
     SELECT * FROM unnest($1::bigint[], $2::text[], $3::bigint[], $4::text[], $5::bigint[], $6::timestamptz[], $7::timestamptz[])`,
    (b) => [col(b, (o) => o.id), col(b, (o) => o.orderNo), col(b, (o) => o.customerId), col(b, (o) => o.status),
      col(b, (o) => o.total), col(b, (o) => ts(o.createdAt)), col(b, (o) => ts(o.updatedAt))]);

  await insertBatched(client, buf.items,
    `INSERT INTO order_items (order_id, product_id, qty, unit_price)
     SELECT * FROM unnest($1::bigint[], $2::bigint[], $3::int[], $4::bigint[])`,
    (b) => [col(b, (i) => i.orderId), col(b, (i) => i.productId), col(b, (i) => i.qty), col(b, (i) => i.unitPrice)]);

  await insertBatched(client, buf.payments,
    `INSERT INTO payments (order_id, provider_invoice_id, provider_payment_id, amount, status, paid_at, refunded_at, created_at)
     SELECT * FROM unnest($1::bigint[], $2::text[], $3::text[], $4::bigint[], $5::text[], $6::timestamptz[], $7::timestamptz[], $8::timestamptz[])`,
    (b) => [col(b, (p) => p.orderId), col(b, (p) => p.invoiceId), col(b, (p) => p.paymentId), col(b, (p) => p.amount),
      col(b, (p) => p.status), col(b, (p) => ts(p.paidAt)), col(b, (p) => ts(p.refundedAt)), col(b, (p) => ts(p.createdAt))]);

  await insertBatched(client, buf.shipments,
    `INSERT INTO shipments (order_id, provider_shipment_id, courier, tracking_no, status, shipped_at, delivered_at, returned_at, created_at, updated_at)
     SELECT * FROM unnest($1::bigint[], $2::text[], $3::text[], $4::text[], $5::text[], $6::timestamptz[], $7::timestamptz[], $8::timestamptz[], $9::timestamptz[], $10::timestamptz[])`,
    (b) => [col(b, (s) => s.orderId), col(b, (s) => s.shipmentId), col(b, (s) => s.courier), col(b, (s) => s.tracking),
      col(b, (s) => s.status), col(b, (s) => ts(s.shippedAt)), col(b, (s) => ts(s.deliveredAt)), col(b, (s) => ts(s.returnedAt)),
      col(b, (s) => ts(s.createdAt)), col(b, (s) => ts(s.updatedAt))]);

  const movements = buf.movements.slice().sort((a, b) => a.at - b.at);
  await insertBatched(client, movements,
    `INSERT INTO stock_movements (product_id, order_id, delta, reason, created_at)
     SELECT * FROM unnest($1::bigint[], $2::bigint[], $3::int[], $4::text[], $5::timestamptz[])`,
    (b) => [col(b, (m) => m.productId), col(b, (m) => m.orderId), col(b, (m) => m.delta), col(b, (m) => m.reason), col(b, (m) => ts(m.at))]);

  const events = buf.events.slice().sort((a, b) => a.receivedAt - b.receivedAt);
  await insertBatched(client, events,
    `INSERT INTO webhook_events (source, event_id, event_type, payload, received_at, processed_at)
     SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::jsonb[], $5::timestamptz[], $6::timestamptz[])`,
    (b) => [col(b, (e) => e.source), col(b, (e) => e.eventId), col(b, (e) => e.eventType),
      col(b, (e) => JSON.stringify(e.payload)), col(b, (e) => ts(e.receivedAt)), col(b, (e) => ts(e.processedAt))]);
}

// ---------------------------------------------------------------------------

async function main() {
  const started = Date.now();
  const rng = createRng(HISTORY_SEED);
  const startMs = Date.parse(HISTORY_START);
  const endMs = Date.parse(HISTORY_END);

  const client = await pool.connect();
  try {
    const { rows: existing } = await client.query('SELECT COUNT(*)::int AS n FROM orders');
    if (existing[0].n > 0) {
      throw new Error('orders table is not empty; run db:reset and db:seed first');
    }

    // Flash-sale SKUs launch with the live window, so history only covers regular products.
    const { rows: products } = await client.query(
      "SELECT id, sku, price FROM products WHERE sku NOT LIKE 'FLASH-%' ORDER BY id",
    );
    const { rows: customerRows } = await client.query('SELECT COUNT(*)::int AS n FROM customers');
    if (products.length === 0 || customerRows[0].n === 0) {
      throw new Error('catalog is empty; run db:seed first');
    }

    const buf = createBuffers();
    const ctx = { buf, products, customerCount: customerRows[0].n, addEvent: makeEventFactory() };
    const stamps = sortedTimestamps(rng, ORDER_COUNT, startMs, endMs);
    stamps.forEach((createdAt, i) => generateOrder(rng, ctx, i + 1, createdAt));
    buf.movements.push(...balanceWithSupply(buf, startMs));

    await client.query('BEGIN');
    await insertAll(client, buf);
    await client.query("SELECT setval('orders_id_seq', $1, true)", [ORDER_COUNT]);
    await client.query("SELECT setval('order_no_seq', $1, true)", [1000 + ORDER_COUNT]);
    await client.query('COMMIT');
    await client.query('ANALYZE');

    console.log(
      `seeded history in ${((Date.now() - started) / 1000).toFixed(1)}s: ` +
      `${buf.orders.length} orders, ${buf.items.length} items, ${buf.payments.length} payments, ` +
      `${buf.shipments.length} shipments, ${buf.movements.length} stock movements, ` +
      `${buf.events.length} webhook events`,
    );
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
