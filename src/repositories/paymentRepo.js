'use strict';

const { query } = require('../db/pool');

const COLUMNS = `id, order_id, provider, provider_invoice_id, provider_payment_id,
                 amount, status, paid_at, refunded_at, created_at`;

async function insertCaptured({ orderId, invoiceId, paymentId, amount, paidAt, at }, db) {
  const { rows } = await query(
    `INSERT INTO payments
       (order_id, provider_invoice_id, provider_payment_id, amount, status, paid_at, created_at)
     VALUES ($1, $2, $3, $4, 'captured', $5, $6)
     RETURNING ${COLUMNS}`,
    [orderId, invoiceId, paymentId, amount, paidAt, at],
    db,
  );
  return rows[0];
}

async function markRefunded(invoiceId, refundedAt, db) {
  const { rows } = await query(
    `UPDATE payments
     SET status = 'refunded', refunded_at = $2
     WHERE provider_invoice_id = $1 AND status = 'captured'
     RETURNING ${COLUMNS}`,
    [invoiceId, refundedAt],
    db,
  );
  return rows;
}

async function listByOrderId(orderId, db) {
  const { rows } = await query(
    `SELECT ${COLUMNS} FROM payments WHERE order_id = $1 ORDER BY id`,
    [orderId],
    db,
  );
  return rows;
}

module.exports = { insertCaptured, markRefunded, listByOrderId };
