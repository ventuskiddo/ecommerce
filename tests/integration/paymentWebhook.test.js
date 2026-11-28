'use strict';

const request = require('supertest');
const { createApp } = require('../../src/app');
const { pool, resetData, productStock, closePool } = require('../helpers/db');
const { envelope, token } = require('../helpers/webhooks');

const app = createApp();

async function placeOrder(items = [{ sku: 'KAOS-BLK', qty: 2 }]) {
  const res = await request(app).post('/api/orders').send({ customerId: 1, items });
  return res.body.order;
}

function sendPayment(body) {
  return request(app).post('/api/webhooks/payments').set('x-callback-token', token()).send(body);
}

beforeEach(resetData);
afterAll(closePool);

describe('POST /api/webhooks/payments', () => {
  test('invoice.paid marks the order paid with one captured payment', async () => {
    const order = await placeOrder();
    const res = await sendPayment(envelope('invoice.paid', {
      invoice_id: 'inv_1', external_id: order.order_no, payment_id: 'pay_1',
      amount: order.total_amount, paid_at: new Date().toISOString(),
    }));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'processed' });

    const detail = await request(app).get(`/api/orders/${order.order_no}`);
    expect(detail.body.order.status).toBe('paid');
    expect(detail.body.payments).toHaveLength(1);
    expect(detail.body.payments[0]).toEqual(expect.objectContaining({ status: 'captured', amount: order.total_amount }));
  });

  test('a repeated delivery of the same event is reported as duplicate', async () => {
    const order = await placeOrder();
    const event = envelope('invoice.paid', {
      invoice_id: 'inv_1', external_id: order.order_no, payment_id: 'pay_1',
      amount: order.total_amount, paid_at: new Date().toISOString(),
    });

    await sendPayment(event);
    const retry = await sendPayment(event);
    expect(retry.body).toEqual({ status: 'duplicate' });

    const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM payments');
    expect(rows[0].n).toBe(1);
  });

  test('invoice.expired on a pending order restores stock', async () => {
    const order = await placeOrder();
    expect(await productStock('KAOS-BLK')).toBe(8);

    const res = await sendPayment(envelope('invoice.expired', {
      invoice_id: 'inv_1', external_id: order.order_no, expired_at: new Date().toISOString(),
    }));
    expect(res.body).toEqual({ status: 'processed' });

    const detail = await request(app).get(`/api/orders/${order.order_no}`);
    expect(detail.body.order.status).toBe('expired');
    expect(await productStock('KAOS-BLK')).toBe(10);
  });

  test('payment.refunded marks the order refunded and restocks', async () => {
    const order = await placeOrder();
    await sendPayment(envelope('invoice.paid', {
      invoice_id: 'inv_1', external_id: order.order_no, payment_id: 'pay_1',
      amount: order.total_amount, paid_at: new Date().toISOString(),
    }));
    await sendPayment(envelope('payment.refunded', {
      invoice_id: 'inv_1', external_id: order.order_no, amount: order.total_amount,
      refunded_at: new Date().toISOString(),
    }));

    const detail = await request(app).get(`/api/orders/${order.order_no}`);
    expect(detail.body.order.status).toBe('refunded');
    expect(detail.body.payments[0].status).toBe('refunded');
    expect(await productStock('KAOS-BLK')).toBe(10);
  });

  test('unknown event types are stored and ignored', async () => {
    const res = await sendPayment(envelope('invoice.reminder_sent', { invoice_id: 'inv_9' }));
    expect(res.body).toEqual({ status: 'ignored' });
    const { rows } = await pool.query('SELECT processed_at FROM webhook_events');
    expect(rows).toEqual([{ processed_at: null }]);
  });

  test('unknown order returns 404', async () => {
    const res = await sendPayment(envelope('invoice.paid', {
      invoice_id: 'inv_x', external_id: 'ORD-999999', payment_id: 'pay_x', amount: 1000,
    }));
    expect(res.status).toBe(404);
  });

  test('rejects a missing or wrong callback token with 401', async () => {
    const body = envelope('invoice.paid', {});
    const missing = await request(app).post('/api/webhooks/payments').send(body);
    const wrong = await request(app).post('/api/webhooks/payments').set('x-callback-token', 'nope').send(body);
    expect(missing.status).toBe(401);
    expect(wrong.status).toBe(401);
  });

  test('rejects a malformed envelope with 400', async () => {
    const noData = await sendPayment({ id: 'evt_1', type: 'invoice.paid' });
    expect(noData.status).toBe(400);

    const badJson = await request(app)
      .post('/api/webhooks/payments')
      .set('x-callback-token', token())
      .set('content-type', 'application/json')
      .send('{"id":');
    expect(badJson.status).toBe(400);
  });
});
