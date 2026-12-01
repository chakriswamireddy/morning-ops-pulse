import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { getDashboardData, type DashboardQuery } from '../services/dashboardService';

export function registerApiRoutes(app: FastifyInstance, dbPool: Pool): void {
  app.get('/api/health', async (_request, reply) => {
    try {
      await dbPool.query('SELECT 1');
      return reply.send({ status: 'ok', database: 'connected' });
    } catch (error) {
      app.log.error(error, 'Database healthcheck failed');
      return reply
        .status(503)
        .send({ status: 'error', database: 'disconnected' });
    }
  });

  app.get<{ Querystring: DashboardQuery }>(
    '/api/dashboard',
    async (request, reply) => {
      try {
        const data = await getDashboardData(dbPool, request.query);
        return reply.send(data);
      } catch (error) {
        const statusCode =
          (error as Error & { statusCode?: number }).statusCode ?? 500;
        if (statusCode >= 500) {
          request.log.error(error, 'Failed to build dashboard payload');
        }
        return reply.status(statusCode).send({
          error:
            statusCode < 500
              ? (error as Error).message
              : 'Internal server error',
        });
      }
    },
  );
}
