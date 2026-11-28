'use strict';

const { query } = require('../db/pool');

async function insert({ productId, orderId = null, delta, reason, at }, db) {
  const { rows } = await query(
    `INSERT INTO stock_movements (product_id, order_id, delta, reason, created_at)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, product_id, order_id, delta, reason, created_at`,
    [productId, orderId, delta, reason, at],
    db,
  );
  return rows[0];
}

module.exports = { insert };
