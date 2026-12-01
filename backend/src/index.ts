import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import type { Pool } from 'pg';
import { createPool } from './db/client';
import { seedDatabase } from './db/seed';
import { registerApiRoutes } from './routes/api';

export async function buildApp(dbPool: Pool): Promise<FastifyInstance> {
  const app = Fastify({ logger: true });

  await app.register(cors, {
    origin: true,
  });

  registerApiRoutes(app, dbPool);
  return app;
}

async function start(): Promise<void> {
  const port = Number(process.env.PORT ?? 4000);
  const host = process.env.HOST ?? '0.0.0.0';
  const dbPool = createPool();

  if (process.env.SEED_ON_START !== 'false') {
    const seedResult = await seedDatabase(dbPool);
    console.log(
      `Seeded ${seedResult.audit.loadedRowCount} rows (${seedResult.audit.flaggedRowCount} flagged, ${seedResult.audit.droppedRowCount} dropped)`,
    );
  }

  const app = await buildApp(dbPool);

  const shutdown = async () => {
    await app.close();
    await dbPool.end();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port, host });
}

if (require.main === module) {
  start().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
