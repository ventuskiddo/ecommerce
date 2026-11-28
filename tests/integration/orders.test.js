'use strict';

const request = require('supertest');
const { createApp } = require('../../src/app');
const { resetData, productStock, closePool } = require('../helpers/db');

const app = createApp();

beforeEach(resetData);
afterAll(closePool);

describe('POST /api/orders', () => {
  test('creates a pending order and decrements stock', async () => {
    const res = await request(app)
      .post('/api/orders')
      .send({ customerId: 1, items: [{ sku: 'KAOS-BLK', qty: 2 }, { sku: 'TOPI-WHT', qty: 1 }] });

    expect(res.status).toBe(201);
    expect(res.body.order.order_no).toBe('ORD-001001');
    expect(res.body.order.status).toBe('pending');
    expect(res.body.order.total_amount).toBe(2 * 79000 + 49000);
    expect(res.body.items).toHaveLength(2);
    expect(await productStock('KAOS-BLK')).toBe(8);
    expect(await productStock('TOPI-WHT')).toBe(1);
  });

  test('returns 409 when stock is insufficient', async () => {
    const res = await request(app)
      .post('/api/orders')
      .send({ customerId: 1, items: [{ sku: 'TOPI-WHT', qty: 3 }] });

    expect(res.status).toBe(409);
    expect(await productStock('TOPI-WHT')).toBe(2);
  });

  test('returns 400 for empty items', async () => {
    const res = await request(app).post('/api/orders').send({ customerId: 1, items: [] });
    expect(res.status).toBe(400);
  });

  test('returns 404 for an unknown SKU', async () => {
    const res = await request(app)
      .post('/api/orders')
      .send({ customerId: 1, items: [{ sku: 'NOPE-000', qty: 1 }] });
    expect(res.status).toBe(404);
  });

  test('returns 404 for an unknown customer', async () => {
    const res = await request(app)
      .post('/api/orders')
      .send({ customerId: 999, items: [{ sku: 'KAOS-BLK', qty: 1 }] });
    expect(res.status).toBe(404);
  });
});

describe('GET /api/orders', () => {
  test('lists orders filtered by status, newest first', async () => {
    await request(app).post('/api/orders').send({ customerId: 1, items: [{ sku: 'KAOS-BLK', qty: 1 }] });
    await request(app).post('/api/orders').send({ customerId: 2, items: [{ sku: 'KAOS-BLK', qty: 1 }] });

    const res = await request(app).get('/api/orders?status=pending&limit=10');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0].order_no).toBe('ORD-001002');
  });

  test('rejects limit above 200', async () => {
    const res = await request(app).get('/api/orders?limit=500');
    expect(res.status).toBe(400);
  });

  test('GET /api/orders/:orderNo returns full detail or 404', async () => {
    await request(app).post('/api/orders').send({ customerId: 1, items: [{ sku: 'KAOS-BLK', qty: 1 }] });

    const found = await request(app).get('/api/orders/ORD-001001');
    expect(found.status).toBe(200);
    expect(found.body).toEqual(
      expect.objectContaining({ order: expect.any(Object), items: expect.any(Array), payments: [], shipments: [] }),
    );

    const missing = await request(app).get('/api/orders/ORD-999999');
    expect(missing.status).toBe(404);
  });
});

describe('GET /api/products and /api/health', () => {
  test('lists the catalog', async () => {
    const res = await request(app).get('/api/products');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(3);
  });

  test('health check', async () => {
    const res = await request(app).get('/api/health');
    expect(res.body).toEqual({ ok: true });
  });
});
