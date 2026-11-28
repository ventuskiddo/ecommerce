'use strict';

const { pool } = require('../../src/db/pool');

const PRODUCTS = [
  { sku: 'KAOS-BLK', name: 'Kaos Polos Hitam', price: 79000, stock: 10 },
  { sku: 'HOODIE-NVY', name: 'Hoodie Navy', price: 189000, stock: 5 },
  { sku: 'TOPI-WHT', name: 'Topi Baseball Putih', price: 49000, stock: 2 },
];

/**
 * Wipe all tables and load 2 customers + 3 products (with matching initial ledger rows).
 */
async function resetData() {
  await pool.query(`
    TRUNCATE webhook_events, shipments, stock_movements, payments,
             order_items, orders, products, customers
    RESTART IDENTITY CASCADE
  `);
  await pool.query("SELECT setval('order_no_seq', 1001, false)");

  await pool.query(`
    INSERT INTO customers (full_name, email, city) VALUES
      ('Budi Santoso', 'budi.santoso.0001@example.test', 'Surabaya'),
      ('Siti Rahayu', 'siti.rahayu.0002@example.test', 'Bandung')
  `);

  for (const p of PRODUCTS) {
    const { rows } = await pool.query(
      'INSERT INTO products (sku, name, price, stock) VALUES ($1, $2, $3, $4) RETURNING id',
      [p.sku, p.name, p.price, p.stock],
    );
    await pool.query(
      "INSERT INTO stock_movements (product_id, delta, reason) VALUES ($1, $2, 'initial')",
      [rows[0].id, p.stock],
    );
  }
}

async function productStock(sku) {
  const { rows } = await pool.query('SELECT stock FROM products WHERE sku = $1', [sku]);
  return rows[0].stock;
}

async function closePool() {
  await pool.end();
}

module.exports = { pool, resetData, productStock, closePool, PRODUCTS };
