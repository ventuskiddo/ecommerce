'use strict';

const productRepo = require('../repositories/productRepo');
const orderRepo = require('../repositories/orderRepo');
const stockMovementRepo = require('../repositories/stockMovementRepo');
const HttpError = require('../utils/HttpError');
const clock = require('../utils/clock');

/**
 * Apply a stock change: update the cached products.stock and append the
 * matching ledger row so both stay in sync.
 */
async function adjust({ productId, delta, reason, orderId = null, at = clock.now() }, db) {
  const product = await productRepo.findById(productId, db);
  if (!product) throw HttpError.notFound(`Product ${productId} not found`);

  const newStock = product.stock + delta;
  const updated = await productRepo.setStock(productId, newStock, at, db);
  await stockMovementRepo.insert({ productId, orderId, delta, reason, at }, db);
  return updated;
}

/**
 * Take stock out of the catalog for each order line. Availability was already
 * checked when the order lines were built, so this just decrements in one statement.
 */
async function reserveLines(orderId, lines, at = clock.now(), db) {
  for (const line of lines) {
    await productRepo.decrementStock(line.productId, line.qty, at, db);
    await stockMovementRepo.insert(
      { productId: line.productId, orderId, delta: -line.qty, reason: 'reserve', at },
      db,
    );
  }
}

/**
 * Put every item of an order back on the shelf (expiry, refund, return).
 */
async function restockOrder(orderId, reason, at = clock.now(), db) {
  const items = await orderRepo.listItems(orderId, db);
  for (const item of items) {
    await adjust({ productId: item.product_id, delta: item.qty, reason, orderId, at }, db);
  }
  return items.length;
}

module.exports = { adjust, reserveLines, restockOrder };
