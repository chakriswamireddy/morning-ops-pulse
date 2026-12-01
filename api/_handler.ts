import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { createPool } from '../backend/src/db/client';
import { seedDatabase } from '../backend/src/db/seed';
import { buildApp } from '../backend/src/index';

let cachedPool: Pool | null = null;
let cachedAppPromise: Promise<FastifyInstance> | null = null;
let seededPromise: Promise<void> | null = null;

function getPool(): Pool {
  if (!cachedPool) {
    cachedPool = createPool();
  }
  return cachedPool;
}

async function ensureSeeded(dbPool: Pool): Promise<void> {
  try {
    const check = await dbPool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM service_usage_daily',
    );
    if (Number(check.rows[0]?.count ?? 0) > 0) {
      return;
    }
  } catch {
    // Table does not exist yet — seedDatabase applies schema.sql and upserts rows
  }
  await seedDatabase(dbPool);
}

async function getApp(autoSeed: boolean): Promise<FastifyInstance> {
  const dbPool = getPool();

  if (autoSeed) {
    if (!seededPromise) {
      seededPromise = ensureSeeded(dbPool).catch((err) => {
        seededPromise = null;
        throw err;
      });
    }
    await seededPromise;
  }

  if (!cachedAppPromise) {
    cachedAppPromise = (async () => {
      const app = await buildApp(dbPool);
      await app.ready();
      return app;
    })().catch((err) => {
      cachedAppPromise = null;
      throw err;
    });
  }

  return cachedAppPromise;
}

export async function forwardToFastify(
  req: IncomingMessage,
  res: ServerResponse,
  expectedPath: string,
  autoSeed: boolean,
): Promise<void> {
  try {
    const app = await getApp(autoSeed);
    const currentUrl = req.url ?? expectedPath;
    if (!currentUrl.startsWith(expectedPath)) {
      const qIdx = currentUrl.indexOf('?');
      const qs = qIdx >= 0 ? currentUrl.slice(qIdx) : '';
      req.url = `${expectedPath}${qs}`;
    }
    app.server.emit('request', req, res);
  } catch (error) {
    console.error('Vercel API handler error:', error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error:
            error instanceof Error ? error.message : 'Internal server error',
        }),
      );
    }
  }
}
