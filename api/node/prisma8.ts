import postgres from '@prisma/orm-postgres/runtime';
import { defineContract, postgres18, postgresDriver } from '@prisma/orm-postgres/contract-builder';
import { pool } from './pg.js';

// an empty contract; ordinarily, use Prisma's `contractFromJson`
const contract = defineContract(
  { requiredCapabilities: [...postgres18, ...postgresDriver] },
  () => ({ models: {} }),
);

const db = postgres({ contract, pg: pool });

const nowPlan = db.raw.sql`SELECT now()`
  .returnsRow({ now: 'pg/timestamptz-date@1' })
  .build();

export default {
  async fetch(request: Request) {
    const [{ now }] = await db.query(nowPlan);
    return new Response(
      JSON.stringify({ now }),
      { headers: { 'Content-Type': 'application/json' } },
    );
  },
};
