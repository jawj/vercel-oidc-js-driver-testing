import { drizzle } from 'drizzle-orm/node-postgres';
import { pool } from './pg.js';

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
