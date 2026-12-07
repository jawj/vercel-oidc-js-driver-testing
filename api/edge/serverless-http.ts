import { neon } from '@neondatabase/serverless';
import { getIntegrationToken } from '@vercel/integrations';

export const config = { runtime: 'edge' };

export default async function fetch(request: Request) {
  const sql = neon(
    process.env.DATABASE_URL!,
    { password: () => getIntegrationToken('neon-staging') },
  );
  const [{ now }] = await sql`SELECT now()`;
  return new Response(
    JSON.stringify({ now }),
    { headers: { 'Content-Type': 'application/json' } },
  );
};
