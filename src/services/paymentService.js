'use strict';

const { withTransaction } = require('../db/pool');
const orderRepo = require('../repositories/orderRepo');
const paymentRepo = require('../repositories/paymentRepo');
const inventoryService = require('./inventoryService');
const HttpError = require('../utils/HttpError');
const clock = require('../utils/clock');

async function requireOrder(orderNo) {
  const order = await orderRepo.findByOrderNo(orderNo);
  if (!order) throw HttpError.notFound(`Order ${orderNo} not found`);
  return order;
}

/**
 * invoice.paid — record the captured payment and mark the order paid.
 */
async function handleInvoicePaid(data, at = clock.now()) {
  const order = await requireOrder(data.external_id);
  const status =  data.amount < order.total_amount ? 'payment_review': 'paid';
  await withTransaction(async (client) => {
    await paymentRepo.insertCaptured(
      {
        orderId: order.id,
        invoiceId: data.invoice_id,
        paymentId: data.payment_id,
        amount: data.amount,
        paidAt: data.paid_at || at,
        at,
      },
      client,
    );
    await orderRepo.updateStatus(order.id, status, at, client);
  });
}

/**
 * invoice.expired — customer never paid; cancel the order and free its stock.
 */
async function handleInvoiceExpired(data, at = clock.now()) {
  const order = await requireOrder(data.external_id);
  // Already expired (e.g. provider re-sent the callback): nothing left to release.
  if (order.status === 'expired') return;

  await orderRepo.updateStatus(order.id, 'expired', at);
  await inventoryService.restockOrder(order.id, 'release', at);
}

/**
 * payment.refunded — mark the payment refunded and put the goods back on the shelf.
 */
async function handlePaymentRefunded(data, at = clock.now()) {
  const order = await requireOrder(data.external_id);

  await withTransaction(async (client) => {
    await paymentRepo.markRefunded(data.invoice_id, data.refunded_at || at, client);
    await orderRepo.updateStatus(order.id, 'refunded', at, client);
  });
  await inventoryService.restockOrder(order.id, 'restock_refund', at);
}

module.exports = { handleInvoicePaid, handleInvoiceExpired, handlePaymentRefunded };
