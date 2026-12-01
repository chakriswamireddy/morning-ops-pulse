import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { buildApp } from '../index';

function createMockPool(
  queryImpl: (sql: string, values?: unknown[]) => Promise<{ rows: unknown[] }>,
): Pool {
  return {
    query: vi.fn(queryImpl),
  } as unknown as Pool;
}

describe('API routes', () => {
  it('GET /api/health returns 200 when Postgres responds and 503 on failure', async () => {
    const okPool = createMockPool(async () => ({ rows: [{ '?column?': 1 }] }));
    const okApp = await buildApp(okPool);
    const okRes = await okApp.inject({ method: 'GET', url: '/api/health' });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json()).toEqual({ status: 'ok', database: 'connected' });
    await okApp.close();

    const badPool = createMockPool(async () => {
      throw new Error('connection refused');
    });
    const badApp = await buildApp(badPool);
    const badRes = await badApp.inject({ method: 'GET', url: '/api/health' });
    expect(badRes.statusCode).toBe(503);
    expect(badRes.json()).toEqual({
      status: 'error',
      database: 'disconnected',
    });
    await badApp.close();
  });

  it('GET /api/dashboard validates date parameters and rejects invalid ranges', async () => {
    const pool = createMockPool(async () => ({ rows: [] }));
    const app = await buildApp(pool);

    const badDate = await app.inject({
      method: 'GET',
      url: '/api/dashboard?startDate=2026-02-30',
    });
    expect(badDate.statusCode).toBe(400);
    expect(badDate.json().error).toContain('startDate');

    const invertedPool = createMockPool(async (sql) => {
      if (sql.includes('ARRAY(SELECT DISTINCT service_name')) {
        return {
          rows: [
            {
              min_date: '2026-10-01',
              max_date: '2026-10-30',
              services: ['auth-api', 'search'],
            },
          ],
        };
      }
      return { rows: [] };
    });
    const invertedApp = await buildApp(invertedPool);
    const invertedRes = await invertedApp.inject({
      method: 'GET',
      url: '/api/dashboard?startDate=2026-10-20&endDate=2026-10-10',
    });
    expect(invertedRes.statusCode).toBe(400);
    expect(invertedRes.json().error).toContain('startDate cannot be after endDate');

    await app.close();
    await invertedApp.close();
  });

  it('GET /api/dashboard passes parameterized filters and returns structured KPI, series, breakdown, alerts, and audit data', async () => {
    const calls: Array<{ sql: string; values: unknown[] | undefined }> = [];

    const pool = createMockPool(async (sql, values) => {
      calls.push({ sql, values });

      if (sql.includes('ARRAY(SELECT DISTINCT service_name')) {
        return {
          rows: [
            {
              min_date: '2026-10-01',
              max_date: '2026-10-30',
              services: ['auth-api', 'search'],
            },
          ],
        };
      }
      if (sql.includes('FROM ingestion_audit')) {
        return {
          rows: [
            {
              id: 1,
              raw_row_count: 241,
              loaded_row_count: 239,
              dropped_row_count: 0,
              flagged_row_count: 5,
              notes: { flagCounts: { missing_metric: 2 } },
              ingested_at: '2026-10-31T08:00:00.000Z',
            },
          ],
        };
      }
      if (sql.includes('GROUP BY recorded_date')) {
        return {
          rows: [
            {
              recorded_date: '2026-10-28',
              requests: '200000',
              err_requests: '200000',
              errors: '6000',
              p95_weighted_num: '200000000',
              p95_requests: '200000',
              total_spend: '120.00',
              spend_requests: '200000',
            },
          ],
        };
      }
      if (sql.includes('GROUP BY service_name, region')) {
        return {
          rows: [
            {
              service_name: 'search',
              region: 'ap-southeast-1',
              row_count: '3',
              flagged_row_count: '1',
              flags: ['negative_value'],
              requests: '200000',
              err_requests: '200000',
              errors: '6000',
              p95_weighted_num: '200000000',
              p95_requests: '200000',
              total_spend: '120.00',
              spend_requests: '200000',
            },
          ],
        };
      }
      if (sql.includes('WITH recent_cutoff AS')) {
        return {
          rows: [
            {
              service_name: 'search',
              bucket: 'baseline',
              day_count: '27',
              requests: '5000000',
              err_requests: '5000000',
              errors: '30000',
              p95_weighted_num: '1250000000',
              p95_requests: '5000000',
              total_spend: '2700.00',
              spend_requests: '5000000',
            },
            {
              service_name: 'search',
              bucket: 'recent',
              day_count: '3',
              requests: '600000',
              err_requests: '600000',
              errors: '18000',
              p95_weighted_num: '720000000',
              p95_requests: '600000',
              total_spend: '360.00',
              spend_requests: '600000',
            },
          ],
        };
      }

      // Current and prior KPI aggregate queries
      const isCurrent = values?.[0] === '2026-10-28';
      return {
        rows: [
          isCurrent
            ? {
                requests: '200000',
                err_requests: '200000',
                errors: '6000',
                p95_weighted_num: '200000000',
                p95_requests: '200000',
                total_spend: '120.00',
                spend_requests: '200000',
              }
            : {
                requests: '200000',
                err_requests: '200000',
                errors: '2000',
                p95_weighted_num: '100000000',
                p95_requests: '200000',
                total_spend: '100.00',
                spend_requests: '200000',
              },
        ],
      };
    });

    const app = await buildApp(pool);
    const res = await app.inject({
      method: 'GET',
      url: '/api/dashboard?service=Search&startDate=2026-10-28&endDate=2026-10-30&search=ap',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(body.meta).toMatchObject({
      datasetMinDate: '2026-10-01',
      datasetMaxDate: '2026-10-30',
      appliedStartDate: '2026-10-28',
      appliedEndDate: '2026-10-30',
      windowDays: 3,
      availableServices: ['auth-api', 'search'],
    });
    expect(body.kpis.errorRatePct).toEqual({
      value: 3,
      previousValue: 1,
      deltaPct: 200,
    });
    expect(body.kpis.weightedP95Ms).toEqual({
      value: 1000,
      previousValue: 500,
      deltaPct: 100,
    });
    expect(body.kpis.totalSpendUsd).toEqual({
      value: 120,
      previousValue: 100,
      deltaPct: 20,
    });
    expect(body.kpis.costPerMillionReqs.value).toBe(600);
    expect(body.alerts).toHaveLength(2);
    expect(body.services[0]).toMatchObject({
      serviceName: 'search',
      regions: ['ap-southeast-1'],
      dataQualityFlags: ['negative_value'],
    });
    expect(body.audit.flaggedRowCount).toBe(5);

    const filteredCalls = calls.filter((c) => c.values && c.values.length === 4);
    expect(filteredCalls.length).toBeGreaterThanOrEqual(4);
    expect(filteredCalls[0].values).toEqual([
      '2026-10-28',
      '2026-10-30',
      'search',
      '%ap%',
    ]);

    await app.close();
  });
});
