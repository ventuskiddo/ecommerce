'use strict';

const { pool } = require('../src/db/pool');
const { createRng } = require('./lib/prng');
const { buildCustomers, buildProducts } = require('./lib/catalog');
const { CATALOG_SEED, CATALOG_CREATED_AT } = require('./lib/seeds');

async function main() {
  const rng = createRng(CATALOG_SEED);
  const customers = buildCustomers(rng);
  const products = buildProducts(rng);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      TRUNCATE webhook_events, shipments, stock_movements, payments,
               order_items, orders, products, customers
      RESTART IDENTITY CASCADE
    `);
    await client.query("SELECT setval('order_no_seq', 1001, false)");

    await client.query(
      `INSERT INTO customers (full_name, email, city, created_at)
       SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::timestamptz[])`,
      [
        customers.map((c) => c.fullName),
        customers.map((c) => c.email),
        customers.map((c) => c.city),
        customers.map(() => CATALOG_CREATED_AT),
      ],
    );

    const { rows } = await client.query(
      `INSERT INTO products (sku, name, price, stock, created_at, updated_at)
       SELECT sku, name, price, stock, $5, $5
       FROM unnest($1::text[], $2::text[], $3::bigint[], $4::int[]) AS t(sku, name, price, stock)
       RETURNING id, stock`,
      [
        products.map((p) => p.sku),
        products.map((p) => p.name),
        products.map((p) => p.price),
        products.map((p) => p.stock),
        CATALOG_CREATED_AT,
      ],
    );

    // Opening balance in the ledger for each product.
    await client.query(
      `INSERT INTO stock_movements (product_id, delta, reason, created_at)
       SELECT product_id, delta, 'initial', $3
       FROM unnest($1::bigint[], $2::int[]) AS t(product_id, delta)`,
      [rows.map((r) => r.id), rows.map((r) => r.stock), CATALOG_CREATED_AT],
    );

    await client.query('COMMIT');
    console.log(`seeded ${customers.length} customers and ${products.length} products`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
