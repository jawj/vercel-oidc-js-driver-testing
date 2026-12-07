import { Pool } from 'pg';
import { parseIntoClientConfig } from 'pg-connection-string';
import { getIntegrationToken } from '@vercel/integrations';
import { attachDatabasePool } from '@vercel/functions';

export const pool = new Pool({  // reused by drizzle and Prisma
  ...parseIntoClientConfig(process.env.DATABASE_URL!),
  password: () => getIntegrationToken('neon-staging'),
  idleTimeoutMillis: 5_000,
});

attachDatabasePool(pool);
pool.on('error', (err) => console.error('Idle client error', err.message));
process.on('SIGTERM', () => pool.end().catch((err) => console.error(err)));

export default {
  async fetch(request: Request) {
    const { rows: [{ now }] } = await pool.query('SELECT now()');
    return new Response(
      JSON.stringify({ now }),
      { headers: { 'Content-Type': 'application/json' } },
    );
  },
};
