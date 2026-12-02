import { randomBytes } from 'node:crypto';
import pg from 'pg';

export async function sameDatabase(first, second) {
  const random = randomBytes(8);
  const key = [random.readInt32BE(0), random.readInt32BE(4)];
  const query = 'SELECT pg_catalog.pg_try_advisory_xact_lock($1, $2) AS locked';
  const clients = [first, second].map((connectionString) => {
    const client = new pg.Client({ connectionString, connectionTimeoutMillis: 5000, query_timeout: 5000 });
    client.on('error', () => {});
    return client;
  });
  try {
    for (const client of clients) {
      await client.connect();
      await client.query('BEGIN READ ONLY');
    }
    const [holder, contender] = clients;
    // The lock is local to one database and disappears when the transaction ends.
    if ((await holder.query(query, key)).rows[0]?.locked !== true) return false;
    return (await contender.query(query, key)).rows[0]?.locked === false;
  } finally {
    await Promise.all(clients.map((client) => client.end()));
  }
}

if (process.argv[1] === '--check-production-databases') {
  let check = 'database configuration';
  const timer = setTimeout(() => {
    console.error(`Database identity check timed out: ${check}`);
    process.exit(1);
  }, 90000);
  try {
    for (const [label, first, second] of JSON.parse(process.env.HANDYGO_DATABASE_CHECKS)) {
      check = label;
      if (!(await sameDatabase(first, second))) throw new Error('Database identity differs');
    }
  } catch {
    console.error(`Could not prove a shared PostgreSQL database for ${check}`);
    process.exitCode = 1;
  } finally {
    clearTimeout(timer);
  }
}
