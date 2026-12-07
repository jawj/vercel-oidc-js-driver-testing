import { Pool, parseIntoClientConfig } from '@neondatabase/serverless';
import { getIntegrationToken } from '@vercel/integrations';
import { waitUntil } from '@vercel/functions';

export const config = { runtime: 'edge' };

export default {
  async fetch(request: Request) {
    const pool = new Pool({
      ...parseIntoClientConfig(process.env.DATABASE_URL!),
      password: () => getIntegrationToken('neon'),
    });
    const { rows: [{ now }] } = await pool.query('SELECT now()');
    waitUntil(pool.end());
    return new Response(
      JSON.stringify({ now }),
      { headers: { 'Content-Type': 'application/json' } },
    );
  },
};
