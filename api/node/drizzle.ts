import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { parseIntoClientConfig } from 'pg-connection-string';
import { getIntegrationToken } from '@vercel/integrations';
import { attachDatabasePool } from '@vercel/functions';

const pool = new Pool({
  ...parseIntoClientConfig(process.env.DATABASE_URL!),
  password: () => getIntegrationToken('neon'),
  idleTimeoutMillis: 5_000,
});

attachDatabasePool(pool);
pool.on('error', (err) => console.error('Idle client error', err.message));
process.on('SIGTERM', () => pool.end().catch((err) => console.error(err)));

const db = drizzle(pool);

export default {
  async fetch(request: Request) {
    const { rows: [{ now }] } = await db.execute('SELECT now()');
    return new Response(
      JSON.stringify({ now }),
      { headers: { 'Content-Type': 'application/json' } },
    );
  },
};
