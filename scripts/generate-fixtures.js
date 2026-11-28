'use strict';

/**
 * Generate fixtures/replay-plan.json: a deterministic, tick-based timeline of
 * checkouts and provider webhooks for the live window starting 2026-09-01.
 *
 * 1 tick = 3 simulated minutes. Requests sharing a tick are sent concurrently.
 * Placeholders resolved by scripts/replay.js from the checkout response:
 *   $ORDER_NO, $TOTAL, $TOTAL_MINUS:<n>
 */

const fs = require('fs');
const path = require('path');
const { createRng } = require('./lib/prng');
const { CATALOG_SEED, REPLAY_SEED, REPLAY_START, TICK_MINUTES } = require('./lib/seeds');
const { buildCustomers, buildProducts, COURIERS, trackingNo } = require('./lib/catalog');

const OUT_FILE = path.join(__dirname, '..', 'fixtures', 'replay-plan.json');

const REGULAR_ORDERS = 1200;
const TICKS_BETWEEN_ORDERS = 2;
const FLASH_BURSTS = [
  { tick: 301, flashIndex: 0 },
  { tick: 901, flashIndex: 1 },
  { tick: 1501, flashIndex: 2 },
  { tick: 2101, flashIndex: 0 },
];

const RATES = {
  neverPaid: 0.18,
  paidAfterExpiry: 0.04,
  concurrentRetry: 0.08,
  lateRetry: 0.05,
  staleExpiry: 0.03,
  underpaid: 0.015,
  refund: 0.05,
  refundBeforePay: 0.4,
  deliveredFirst: 0.05,
  returned: 0.025,
};

function catalog() {
  // Rebuild the same catalog as scripts/seed.js (same seed, same call order).
  const rng = createRng(CATALOG_SEED);
  const customers = buildCustomers(rng);
  const products = buildProducts(rng);
  return {
    customerCount: customers.length,
    regular: products.filter((p) => !p.flashSale).map((p) => p.sku),
    flash: products.filter((p) => p.flashSale).map((p) => p.sku),
  };
}

function createPlanBuilder(rng) {
  const ticks = new Map();
  let eventSeq = 0;
  const startMs = Date.parse(REPLAY_START);
  const tickTime = (tick) => new Date(startMs + tick * TICK_MINUTES * 60 * 1000).toISOString();

  function push(tick, request) {
    if (!ticks.has(tick)) ticks.set(tick, []);
    ticks.get(tick).push(request);
  }

  function checkout(tick, ref, body) {
    push(tick, { kind: 'checkout', ref, body });
  }

  /**
   * Schedule one provider event, plus any concurrent / late retries of it.
   */
  function webhook(tick, ref, source, type, data) {
    eventSeq += 1;
    const envelope = {
      id: `evt_r${String(eventSeq).padStart(6, '0')}`,
      type,
      created: tickTime(tick),
      data,
    };
    const request = { kind: 'webhook', ref, source, envelope };
    push(tick, request);
    if (rng.chance(RATES.concurrentRetry)) push(tick, { ...request, retry: 'concurrent' });
    if (rng.chance(RATES.lateRetry)) push(tick + rng.int(20, 60), { ...request, retry: 'late' });
  }

  function toJSON() {
    return {
      seed: REPLAY_SEED,
      startAt: REPLAY_START,
      tickMinutes: TICK_MINUTES,
      ticks: [...ticks.entries()]
        .sort(([a], [b]) => a - b)
        .map(([tick, requests]) => ({ tick, requests })),
    };
  }

  return { checkout, webhook, tickTime, toJSON };
}

function randomItems(rng, skus) {
  return rng.sample(skus, rng.int(1, 3)).map((sku) => ({ sku, qty: rng.int(1, 3) }));
}

/**
 * Payment, refund and shipping events for one order placed at `tick`.
 */
function scheduleLifecycle(rng, plan, ref, tick) {
  const n = ref.slice(1);
  const invoice = `inv_${ref}`;
  const at = plan.tickTime;
  const scenario = rng.next();

  const expire = (t) => plan.webhook(t, ref, 'payment', 'invoice.expired', {
    invoice_id: invoice, external_id: '$ORDER_NO', expired_at: at(t),
  });

  if (scenario < RATES.neverPaid) {
    expire(tick + 24);
    return;
  }

  let paidTick;
  if (scenario < RATES.neverPaid + RATES.paidAfterExpiry) {
    expire(tick + 24);
    paidTick = tick + 24 + rng.int(2, 10);
  } else {
    paidTick = tick + rng.int(1, 20);
  }

  const amount = rng.chance(RATES.underpaid) ? `$TOTAL_MINUS:${rng.int(1, 5) * 1000}` : '$TOTAL';

  if (rng.chance(RATES.refund)) {
    let refundTick;
    if (rng.chance(RATES.refundBeforePay)) {
      refundTick = paidTick;
      paidTick += rng.int(1, 3);
    } else {
      refundTick = paidTick + rng.int(5, 30);
    }
    plan.webhook(refundTick, ref, 'payment', 'payment.refunded', {
      invoice_id: invoice, external_id: '$ORDER_NO', amount, refunded_at: at(refundTick),
    });
    plan.webhook(paidTick, ref, 'payment', 'invoice.paid', {
      invoice_id: invoice, external_id: '$ORDER_NO', payment_id: `pay_${ref}`, amount, paid_at: at(paidTick),
    });
    return;
  }

  plan.webhook(paidTick, ref, 'payment', 'invoice.paid', {
    invoice_id: invoice, external_id: '$ORDER_NO', payment_id: `pay_${ref}`, amount, paid_at: at(paidTick),
  });

  if (rng.chance(RATES.staleExpiry)) expire(paidTick + rng.int(1, 6));

  // Shipping
  const courier = rng.pick(COURIERS);
  const shipment = {
    order_no: '$ORDER_NO',
    shipment_id: `shp_${ref}`,
    courier,
    tracking_no: trackingNo(courier, 500000 + Number(n)),
  };
  let createdTick = paidTick + rng.int(5, 15);
  let deliveredTick = createdTick + rng.int(20, 40);
  if (rng.chance(RATES.deliveredFirst)) {
    // Courier sync lag: delivery scan reaches us first.
    deliveredTick = createdTick;
    createdTick = deliveredTick + (rng.chance(0.5) ? 0 : rng.int(1, 3));
  }
  plan.webhook(createdTick, ref, 'shipping', 'shipment.created', { ...shipment, occurred_at: at(createdTick) });
  plan.webhook(deliveredTick, ref, 'shipping', 'shipment.delivered', { ...shipment, occurred_at: at(deliveredTick) });

  if (rng.chance(RATES.returned)) {
    const returnedTick = Math.max(createdTick, deliveredTick) + rng.int(10, 30);
    plan.webhook(returnedTick, ref, 'shipping', 'shipment.returned', { ...shipment, occurred_at: at(returnedTick) });
  }
}

function main() {
  const rng = createRng(REPLAY_SEED);
  const { customerCount, regular, flash } = catalog();
  const plan = createPlanBuilder(rng);
  let orderSeq = 0;
  const nextRef = () => {
    orderSeq += 1;
    return `o${String(orderSeq).padStart(5, '0')}`;
  };

  for (let i = 0; i < REGULAR_ORDERS; i += 1) {
    const tick = i * TICKS_BETWEEN_ORDERS;
    const ref = nextRef();
    plan.checkout(tick, ref, { customerId: rng.int(1, customerCount), items: randomItems(rng, regular) });
    scheduleLifecycle(rng, plan, ref, tick);
  }

  for (const burst of FLASH_BURSTS) {
    const buyers = rng.int(10, 14);
    for (let b = 0; b < buyers; b += 1) {
      const ref = nextRef();
      const items = [{ sku: flash[burst.flashIndex], qty: rng.int(1, 2) }];
      if (rng.chance(0.3)) items.push({ sku: rng.pick(regular), qty: 1 });
      plan.checkout(burst.tick, ref, { customerId: rng.int(1, customerCount), items });
      scheduleLifecycle(rng, plan, ref, burst.tick);
    }
  }

  const json = plan.toJSON();
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, `${JSON.stringify(json)}\n`);

  const requests = json.ticks.reduce((sum, t) => sum + t.requests.length, 0);
  console.log(`wrote ${path.relative(process.cwd(), OUT_FILE)}: ${orderSeq} orders, ${requests} requests over ${json.ticks.length} ticks`);
}

main();
