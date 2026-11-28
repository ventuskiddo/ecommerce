'use strict';

const { query } = require('../db/pool');

const COLUMNS = 'id, sku, name, price, stock, created_at, updated_at';

async function listAll(db) {
  const { rows } = await query(`SELECT ${COLUMNS} FROM products ORDER BY id`, [], db);
  return rows;
}

async function findById(id, db) {
  const { rows } = await query(`SELECT ${COLUMNS} FROM products WHERE id = $1`, [id], db);
  return rows[0] || null;
}

async function findBySku(sku, db) {
  const { rows } = await query(`SELECT ${COLUMNS} FROM products WHERE sku = $1`, [sku], db);
  return rows[0] || null;
}

async function setStock(id, stock, at, db) {
  const { rows } = await query(
    `UPDATE products SET stock = $2, updated_at = $3 WHERE id = $1 RETURNING ${COLUMNS}`,
    [id, stock, at],
    db,
  );
  return rows[0] || null;
}

async function decrementStock(id, qty, at, db) {
  const { rows } = await query(
    `UPDATE products SET stock = stock - $2, updated_at = $3 WHERE id = $1 RETURNING ${COLUMNS}`,
    [id, qty, at],
    db,
  );
  return rows[0] || null;
}

module.exports = { listAll, findById, findBySku, setStock, decrementStock };
