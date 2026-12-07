import postgres from 'postgres';
import { getIntegrationToken } from '@vercel/integrations';
import { attachPostgresJsPool } from '../../lib/postgresjs-attach.js';

const sql = postgres(process.env.DATABASE_URL!, {
  password: () => getIntegrationToken('neon-staging'),
  idle_timeout: 5,
});

attachPostgresJsPool(sql);
process.on('SIGTERM', () => sql.end().catch(() => {}));

export default {
  async fetch(request: Request) {
    const [{ now }] = await sql`SELECT now()`;
    return new Response(
      JSON.stringify({ now }),
      { headers: { 'Content-Type': 'application/json' } },
    );
  },
};
