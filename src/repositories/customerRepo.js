'use strict';

const { query } = require('../db/pool');

async function findById(id, db) {
  const { rows } = await query(
    'SELECT id, full_name, email, city, created_at FROM customers WHERE id = $1',
    [id],
    db,
  );
  return rows[0] || null;
}

module.exports = { findById };
