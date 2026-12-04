import { getIntegrationToken } from '@vercel/integrations';
import { attachDatabasePool } from '@vercel/functions';

const DATABASE_URL = process.env.JSOIDC_DATABASE_URL;
if (!DATABASE_URL) throw new Error('JSOIDC_DATABASE_URL is not set');

const NEON_STORE_ID = process.env.JSOIDC_DATABASE_URL;
if (!NEON_STORE_ID) throw new Error('NEON_STORE_ID is not set');

// pg

import { Pool } from 'pg';
import { parseIntoClientConfig } from 'pg-connection-string';

const pool = new Pool({
  ...parseIntoClientConfig(DATABASE_URL),
  password: () => getIntegrationToken('neon-staging'),
  idleTimeoutMillis: 5_000,
});

attachDatabasePool(pool);
pool.on('error', (err) => console.error('idle client error', err.message));
process.on('SIGTERM', () => pool.end().catch(() => {}));

// postgres.js

import postgres from 'postgres';
import { attachPostgresJsPool } from './_postgres_js.js';

const sql = postgres(DATABASE_URL, {
  password: () => getIntegrationToken('neon-staging'),
  idle_timeout: 5,
});

attachPostgresJsPool(sql);
process.on('SIGTERM', () => sql.end().catch(() => {}));

// handler

export default {
  async fetch(request: Request) {
    let body: string | null = null;
    const opts = { status: 200, headers: { 'content-type': 'text/plain' } };

    const url = new URL(request.url);
    const endpoint = url.search.slice(1);
    switch (endpoint) {
      case 'pg': {
        const { rows: [{ now }] } = await pool.query('SELECT now()');
        body = `pg: it's now ${now.toISOString()}`;
        break;
      }
      case 'postgres': {
        const [{ now }] = await sql`SELECT now()`;
        body = `postgres.js: it's now ${now.toISOString()}`;
        break;
      }
      case 'serverless': {
        body = `not yet implemented`;
        break;
      }
      case 'drizzle': {
        body = `not yet implemented`;
        break;
      }
      case 'prisma': {
        body = `not yet implemented`;
        break;
      }
      default:
        opts.status = 404;
        body = `${url.pathname} was not found`;
    }

    return new Response(body, opts);
  },
};
