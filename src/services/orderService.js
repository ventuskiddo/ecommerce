'use strict';

const { withTransaction } = require('../db/pool');
const customerRepo = require('../repositories/customerRepo');
const productRepo = require('../repositories/productRepo');
const orderRepo = require('../repositories/orderRepo');
const paymentRepo = require('../repositories/paymentRepo');
const shipmentRepo = require('../repositories/shipmentRepo');
const inventoryService = require('./inventoryService');
const HttpError = require('../utils/HttpError');
const clock = require('../utils/clock');

/**
 * Merge repeated SKUs so { KAOS-BLK x1, KAOS-BLK x2 } becomes one line of 3.
 */
function mergeItems(items) {
  const bySku = new Map();
  for (const { sku, qty } of items) {
    bySku.set(sku, (bySku.get(sku) || 0) + qty);
  }
  return [...bySku.entries()].map(([sku, qty]) => ({ sku, qty }));
}

/**
 * Resolve SKUs to products, price each line and make sure there is enough stock.
 */
async function buildLines(items) {
  const lines = [];
  for (const { sku, qty } of mergeItems(items)) {
    const product = await productRepo.findBySku(sku);
    if (!product) throw HttpError.notFound(`Unknown SKU ${sku}`);
    if (product.stock < qty) {
      throw HttpError.conflict(`Insufficient stock for ${sku}`, {
        sku,
        requested: qty,
        available: product.stock,
      });
    }
    lines.push({ productId: product.id, sku, qty, unitPrice: product.price });
  }
  return lines;
}

async function getDetail(order) {
  const [items, payments, shipments] = await Promise.all([
    orderRepo.listItems(order.id),
    paymentRepo.listByOrderId(order.id),
    shipmentRepo.listByOrderId(order.id),
  ]);
  return { order, items, payments, shipments };
}

async function checkout({ customerId, items }) {
  const at = clock.now();
  const customer = await customerRepo.findById(customerId);
  if (!customer) throw HttpError.notFound(`Customer ${customerId} not found`);

  const lines = await buildLines(items);
  const totalAmount = lines.reduce((sum, line) => sum + line.qty * line.unitPrice, 0);

  const order = await withTransaction(async (client) => {
    const created = await orderRepo.create({ customerId, totalAmount, at }, client);
    for (const line of lines) {
      await orderRepo.insertItem(
        { orderId: created.id, productId: line.productId, qty: line.qty, unitPrice: line.unitPrice },
        client,
      );
    }
    return created;
  });

  // Order is persisted; hold the stock for it until payment or expiry.
  await inventoryService.reserveLines(order.id, lines, at);

  return getDetail(order);
}

async function listOrders({ status, limit, offset }) {
  return orderRepo.list({ status, limit, offset });
}

async function getByOrderNo(orderNo) {
  const order = await orderRepo.findByOrderNo(orderNo);
  if (!order) throw HttpError.notFound(`Order ${orderNo} not found`);
  return getDetail(order);
}

module.exports = { checkout, listOrders, getByOrderNo, buildLines };
