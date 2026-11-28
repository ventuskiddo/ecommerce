'use strict';

const { query } = require('../db/pool');

const COLUMNS = 'id, order_no, customer_id, status, total_amount, created_at, updated_at';

async function create({ customerId, totalAmount, at }, db) {
  const { rows } = await query(
    `INSERT INTO orders (customer_id, status, total_amount, created_at, updated_at)
     VALUES ($1, 'pending', $2, $3, $3)
     RETURNING ${COLUMNS}`,
    [customerId, totalAmount, at],
    db,
  );
  return rows[0];
}

async function insertItem({ orderId, productId, qty, unitPrice }, db) {
  const { rows } = await query(
    `INSERT INTO order_items (order_id, product_id, qty, unit_price)
     VALUES ($1, $2, $3, $4)
     RETURNING id, order_id, product_id, qty, unit_price`,
    [orderId, productId, qty, unitPrice],
    db,
  );
  return rows[0];
}

async function findById(id, db) {
  const { rows } = await query(`SELECT ${COLUMNS} FROM orders WHERE id = $1`, [id], db);
  return rows[0] || null;
}

async function findByOrderNo(orderNo, db) {
  const { rows } = await query(`SELECT ${COLUMNS} FROM orders WHERE order_no = $1`, [orderNo], db);
  return rows[0] || null;
}

async function listItems(orderId, db) {
  const { rows } = await query(
    `SELECT oi.id, oi.product_id, p.sku, p.name, oi.qty, oi.unit_price,
            oi.qty * oi.unit_price AS line_total
     FROM order_items oi
     JOIN products p ON p.id = oi.product_id
     WHERE oi.order_id = $1
     ORDER BY oi.id`,
    [orderId],
    db,
  );
  return rows;
}

async function list({ status = null, limit, offset }, db) {
  const { rows } = await query(
    `SELECT ${COLUMNS}
     FROM orders
     WHERE ($1::text IS NULL OR status = $1)
     ORDER BY created_at DESC
     LIMIT $2 OFFSET $3`,
    [status, limit, offset],
    db,
  );
  return rows;
}

async function updateStatus(id, status, at, db) {
  const { rows } = await query(
    `UPDATE orders SET status = $2, updated_at = $3 WHERE id = $1 RETURNING ${COLUMNS}`,
    [id, status, at],
    db,
  );
  return rows[0] || null;
}

module.exports = {
  create,
  insertItem,
  findById,
  findByOrderNo,
  listItems,
  list,
  updateStatus,
};
