import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../prisma7/generated/client.js';
import { pool } from './pg.js';

const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

export default {
  async fetch(request: Request) {
    const [{ now }] = await prisma.$queryRaw<{ now: Date }[]>`SELECT now()`;
    return new Response(
      JSON.stringify({ now }),
      { headers: { 'Content-Type': 'application/json' } },
    );
  },
};
