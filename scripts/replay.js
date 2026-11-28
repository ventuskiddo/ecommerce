'use strict';

/**
 * Replay fixtures/replay-plan.json against the real app, in-process.
 *
 * The app is started on an ephemeral port; for each tick the clock is pinned to the
 * simulated time and every request in that tick is sent concurrently (Promise.all),
 * exactly like simultaneous provider callbacks and checkouts in production.
 */

const fs = require('fs');
const path = require('path');
const config = require('../src/config');
const { createApp } = require('../src/app');
const { pool } = require('../src/db/pool');
const clock = require('../src/utils/clock');

const PLAN_FILE = process.env.REPLAY_PLAN || path.join(__dirname, '..', 'fixtures', 'replay-plan.json');

const WEBHOOK_PATHS = {
  payment: '/api/webhooks/payments',
  shipping: '/api/webhooks/shipping',
};

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

/**
 * Replace $ORDER_NO / $TOTAL / $TOTAL_MINUS:<n> placeholders in a webhook payload.
 */
function resolvePlaceholders(value, order) {
  if (Array.isArray(value)) return value.map((v) => resolvePlaceholders(v, order));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, resolvePlaceholders(v, order)]),
    );
  }
  if (value === '$ORDER_NO') return order.orderNo;
  if (value === '$TOTAL') return order.total;
  if (typeof value === 'string' && value.startsWith('$TOTAL_MINUS:')) {
    return order.total - Number(value.slice('$TOTAL_MINUS:'.length));
  }
  return value;
}

function createStats() {
  const counts = {};
  const errors = [];
  return {
    record(label, outcome) {
      counts[label] = counts[label] || {};
      counts[label][outcome] = (counts[label][outcome] || 0) + 1;
    },
    error(message) {
      if (errors.length < 10) errors.push(message);
    },
    counts,
    errors,
  };
}

function createSender(baseUrl, orders, stats) {
  async function post(urlPath, body, headers = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  }

  async function sendCheckout(request) {
    const { status, json } = await post('/api/orders', request.body);
    stats.record('checkout', String(status));
    if (status === 201) {
      orders.set(request.ref, { orderNo: json.order.order_no, total: json.order.total_amount });
    } else if (status >= 500) {
      stats.error(`checkout ${request.ref}: ${status} ${JSON.stringify(json)}`);
    }
  }

  async function sendWebhook(request) {
    const label = `${request.source}:${request.envelope.type}`;
    const order = orders.get(request.ref);
    if (!order) {
      // Checkout was rejected (e.g. out of stock), so the provider never saw an invoice.
      stats.record(label, 'skipped');
      return;
    }
    const body = resolvePlaceholders(request.envelope, order);
    const { status, json } = await post(WEBHOOK_PATHS[request.source], body, {
      'x-callback-token': config.webhookCallbackToken,
    });
    stats.record(label, status === 200 ? json.status : String(status));
    if (status >= 500) stats.error(`${label} ${request.ref}: ${status} ${JSON.stringify(json)}`);
  }

  return (request) => (request.kind === 'checkout' ? sendCheckout(request) : sendWebhook(request));
}

function printSummary(stats, plan, elapsedMs) {
  console.log('\nreplay summary');
  console.log('--------------');
  for (const [label, outcomes] of Object.entries(stats.counts).sort()) {
    const parts = Object.entries(outcomes).sort().map(([k, v]) => `${k}=${v}`).join('  ');
    console.log(`${label.padEnd(28)} ${parts}`);
  }
  const requests = plan.ticks.reduce((sum, t) => sum + t.requests.length, 0);
  console.log(`\n${requests} requests over ${plan.ticks.length} ticks in ${(elapsedMs / 1000).toFixed(2)}s`);
  if (stats.errors.length) {
    console.log('\nserver errors (first 10):');
    stats.errors.forEach((e) => console.log(`  ${e}`));
  }
}

async function main() {
  const plan = JSON.parse(fs.readFileSync(PLAN_FILE, 'utf8'));
  const startMs = Date.parse(plan.startAt);
  const tickMs = plan.tickMinutes * 60 * 1000;

  const server = await listen(createApp());
  const { port } = server.address();
  const orders = new Map();
  const stats = createStats();
  const send = createSender(`http://127.0.0.1:${port}`, orders, stats);

  const started = Date.now();
  try {
    for (const { tick, requests } of plan.ticks) {
      clock.pin(new Date(startMs + tick * tickMs));
      await Promise.all(requests.map(send));
    }
  } finally {
    clock.pin(null);
    server.close();
  }
  printSummary(stats, plan, Date.now() - started);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
