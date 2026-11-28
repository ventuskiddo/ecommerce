'use strict';

const fs = require('fs');
const path = require('path');

const MIGRATIONS_DIR = path.join(__dirname, '..', '..', 'db', 'migrations');

function listMigrationFiles() {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort();
}

async function ensureMigrationsTable(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name       TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}

async function appliedMigrations(db) {
  const { rows } = await db.query('SELECT name FROM schema_migrations');
  return new Set(rows.map((row) => row.name));
}

/**
 * Apply every pending migration in filename order, each in its own transaction.
 * Returns the list of migration names that were applied.
 */
async function migrate(pool, { log = () => {} } = {}) {
  const client = await pool.connect();
  try {
    await ensureMigrationsTable(client);
    const done = await appliedMigrations(client);
    const applied = [];

    for (const file of listMigrationFiles()) {
      if (done.has(file)) continue;
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        err.message = `Migration ${file} failed: ${err.message}`;
        throw err;
      }
      applied.push(file);
      log(`applied ${file}`);
    }
    return applied;
  } finally {
    client.release();
  }
}

/**
 * Drop and recreate the public schema. Destroys all data in the target database.
 */
async function resetSchema(pool) {
  await pool.query('DROP SCHEMA IF EXISTS public CASCADE');
  await pool.query('CREATE SCHEMA public');
}

module.exports = { migrate, resetSchema, listMigrationFiles };
