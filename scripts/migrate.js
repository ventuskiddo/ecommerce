'use strict';

const { pool } = require('../src/db/pool');
const { migrate } = require('../src/db/migrator');

async function main() {
  const applied = await migrate(pool, { log: (msg) => console.log(msg) });
  console.log(applied.length ? `${applied.length} migration(s) applied` : 'schema is up to date');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
