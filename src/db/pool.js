'use strict';

const { Pool, types } = require('pg');
const config = require('../config');

// BIGINT (int8, OID 20) -> JS Number. IDR amounts and row counts stay far below
// Number.MAX_SAFE_INTEGER, and plain numbers serialize cleanly in JSON responses.
types.setTypeParser(20, (val) => Number(val));

const pool = new Pool({
  connectionString: config.databaseUrl,
  max: config.poolMax,
});

/**
 * Run a single statement. Pass a transaction client as `db` to run inside it.
 */
function query(text, params = [], db = pool) {
  return db.query(text, params);
}

/**
 * Run `fn(client)` inside BEGIN/COMMIT, rolling back on any error.
 */
async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, withTransaction };
