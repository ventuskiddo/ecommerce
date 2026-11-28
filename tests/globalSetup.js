'use strict';

const { Pool } = require('pg');

module.exports = async function globalSetup() {
  require('./setupEnv');
  require('dotenv').config();
  const { migrate, resetSchema } = require('../src/db/migrator');

  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  try {
    await resetSchema(pool);
    await migrate(pool);
  } finally {
    await pool.end();
  }
};
