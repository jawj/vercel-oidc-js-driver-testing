import { Pool, parseIntoClientConfig } from '@neondatabase/serverless';
import { getIntegrationToken } from '@vercel/integrations';
import { waitUntil } from '@vercel/functions';

export const config = { runtime: 'edge' };

export default async function fetch(request: Request) {
  const pool = new Pool({
    ...parseIntoClientConfig(process.env.DATABASE_URL!),
    password: () => getIntegrationToken('neon-staging'),
  });
  
  try {
    const { rows: [{ now }] } = await pool.query('SELECT now()');
    return Response.json({ now });

  } finally {
    waitUntil(pool.end());
  }
};
