'use strict';

const request = require('supertest');
const { createApp } = require('../../src/app');
const { resetData, productStock, closePool } = require('../helpers/db');
const { envelope, token } = require('../helpers/webhooks');

const app = createApp();

async function placePaidOrder() {
  const res = await request(app)
    .post('/api/orders')
    .send({ customerId: 2, items: [{ sku: 'HOODIE-NVY', qty: 1 }] });
  const order = res.body.order;
  await request(app).post('/api/webhooks/payments').set('x-callback-token', token()).send(
    envelope('invoice.paid', {
      invoice_id: 'inv_1', external_id: order.order_no, payment_id: 'pay_1',
      amount: order.total_amount, paid_at: new Date().toISOString(),
    }),
  );
  return order;
}

function sendShipping(type, order, extra = {}) {
  return request(app).post('/api/webhooks/shipping').set('x-callback-token', token()).send(
    envelope(type, {
      order_no: order.order_no,
      shipment_id: 'shp_1',
      courier: 'express_courier',
      tracking_no: 'EXP0000001',
      occurred_at: new Date().toISOString(),
      ...extra,
    }),
  );
}

beforeEach(resetData);
afterAll(closePool);

describe('POST /api/webhooks/shipping', () => {
  test('created -> delivered updates the order and shipment with timestamps', async () => {
    const order = await placePaidOrder();

    const created = await sendShipping('shipment.created', order);
    expect(created.body).toEqual({ status: 'processed' });
    let detail = await request(app).get(`/api/orders/${order.order_no}`);
    expect(detail.body.order.status).toBe('shipped');
    expect(detail.body.shipments).toHaveLength(1);
    expect(detail.body.shipments[0].shipped_at).not.toBeNull();

    await sendShipping('shipment.delivered', order);
    detail = await request(app).get(`/api/orders/${order.order_no}`);
    expect(detail.body.order.status).toBe('delivered');
    expect(detail.body.shipments).toHaveLength(1);
    expect(detail.body.shipments[0].status).toBe('delivered');
    expect(detail.body.shipments[0].delivered_at).not.toBeNull();
  });

  test('returned marks the order returned and restocks', async () => {
    const order = await placePaidOrder();
    expect(await productStock('HOODIE-NVY')).toBe(4);

    await sendShipping('shipment.created', order);
    await sendShipping('shipment.delivered', order);
    await sendShipping('shipment.returned', order);

    const detail = await request(app).get(`/api/orders/${order.order_no}`);
    expect(detail.body.order.status).toBe('returned');
    expect(detail.body.shipments[0].status).toBe('returned');
    expect(detail.body.shipments[0].returned_at).not.toBeNull();
    expect(await productStock('HOODIE-NVY')).toBe(5);
  });

  test('unknown order returns 404', async () => {
    const res = await sendShipping('shipment.created', { order_no: 'ORD-999999' });
    expect(res.status).toBe(404);
  });
});
