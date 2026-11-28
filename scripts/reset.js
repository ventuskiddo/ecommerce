'use strict';

const config = require('../src/config');
const { pool } = require('../src/db/pool');
const { migrate, resetSchema } = require('../src/db/migrator');

async function main() {
  console.log(`resetting schema on ${config.databaseUrl.replace(/:[^:@/]+@/, ':***@')}`);
  await resetSchema(pool);
  await migrate(pool, { log: (msg) => console.log(msg) });
  console.log('reset complete');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
