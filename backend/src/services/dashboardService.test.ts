import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sanitizeUsageDataset } from '../lib/sanitizer';
import {
  computeDeltaPct,
  computePriorWindow,
  detectDegradations,
  type ServiceWindowStats,
} from './dashboardService';

describe('computePriorWindow', () => {
  it('computes equal-length preceding window for 7-day and 30-day ranges', () => {
    expect(computePriorWindow('2026-10-24', '2026-10-30')).toEqual({
      prevStartDate: '2026-10-17',
      prevEndDate: '2026-10-23',
      windowDays: 7,
    });

    expect(computePriorWindow('2026-10-01', '2026-10-30')).toEqual({
      prevStartDate: '2026-09-01',
      prevEndDate: '2026-09-30',
      windowDays: 30,
    });

    expect(computePriorWindow('2026-10-15', '2026-10-15')).toEqual({
      prevStartDate: '2026-10-14',
      prevEndDate: '2026-10-14',
      windowDays: 1,
    });
  });
});

describe('computeDeltaPct', () => {
  it('computes rounded percentage deltas and handles null/zero safely', () => {
    expect(computeDeltaPct(150, 100)).toBe(50);
    expect(computeDeltaPct(80, 100)).toBe(-20);
    expect(computeDeltaPct(10, 0)).toBeNull();
    expect(computeDeltaPct(null, 100)).toBeNull();
    expect(computeDeltaPct(100, null)).toBeNull();
  });
});

describe('detectDegradations', () => {
  it('flags error rate spikes >= 1.5x only when recent error rate >= 0.5%', () => {
    const baselines: ServiceWindowStats[] = [
      {
        serviceName: 'search',
        dayCount: 27,
        requests: 1_000_000,
        errors: 5_000,
        errorRatePct: 0.5,
        weightedP95Ms: 250,
        totalSpendUsd: 2700,
      },
      {
        serviceName: 'auth-api',
        dayCount: 27,
        requests: 1_000_000,
        errors: 1_000,
        errorRatePct: 0.1,
        weightedP95Ms: 90,
        totalSpendUsd: 900,
      },
    ];
    const recents: ServiceWindowStats[] = [
      {
        serviceName: 'search',
        dayCount: 3,
        requests: 100_000,
        errors: 900,
        errorRatePct: 0.9,
        weightedP95Ms: 260,
        totalSpendUsd: 300,
      },
      {
        serviceName: 'auth-api',
        dayCount: 3,
        requests: 100_000,
        errors: 300,
        errorRatePct: 0.3, // 3x increase, but below 0.5% floor
        weightedP95Ms: 92,
        totalSpendUsd: 100,
      },
    ];

    const alerts = detectDegradations(baselines, recents);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      service: 'search',
      metric: 'error_rate',
      baselineValue: 0.5,
      recentValue: 0.9,
      pctChange: 80,
    });
  });

  it('flags weighted P95 latency spikes >= 25%', () => {
    const baselines: ServiceWindowStats[] = [
      {
        serviceName: 'reports',
        dayCount: 10,
        requests: 100_000,
        errors: 400,
        errorRatePct: 0.4,
        weightedP95Ms: 400,
        totalSpendUsd: 500,
      },
    ];
    const recents: ServiceWindowStats[] = [
      {
        serviceName: 'reports',
        dayCount: 3,
        requests: 30_000,
        errors: 120,
        errorRatePct: 0.4,
        weightedP95Ms: 520,
        totalSpendUsd: 150,
      },
    ];

    const alerts = detectDegradations(baselines, recents);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      service: 'reports',
      metric: 'p95_latency',
      pctChange: 30,
    });
  });

  it('flags daily spend spikes >= 30% only when not explained by traffic surge', () => {
    const baselines: ServiceWindowStats[] = [
      {
        serviceName: 'media-resize',
        dayCount: 10,
        requests: 100_000,
        errors: 200,
        errorRatePct: 0.2,
        weightedP95Ms: 300,
        totalSpendUsd: 1000, // $100/day, 10k req/day
      },
      {
        serviceName: 'web-gateway',
        dayCount: 10,
        requests: 1_000_000,
        errors: 1000,
        errorRatePct: 0.1,
        weightedP95Ms: 40,
        totalSpendUsd: 1000, // $100/day, 100k req/day
      },
    ];
    const recents: ServiceWindowStats[] = [
      {
        serviceName: 'media-resize',
        dayCount: 3,
        requests: 30_000, // 10k req/day (0% growth)
        errors: 60,
        errorRatePct: 0.2,
        weightedP95Ms: 300,
        totalSpendUsd: 450, // $150/day (+50% spend)
      },
      {
        serviceName: 'web-gateway',
        dayCount: 3,
        requests: 420_000, // 140k req/day (+40% traffic)
        errors: 420,
        errorRatePct: 0.1,
        weightedP95Ms: 40,
        totalSpendUsd: 420, // $140/day (+40% spend proportional to traffic)
      },
    ];

    const alerts = detectDegradations(baselines, recents);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      service: 'media-resize',
      metric: 'daily_spend',
      pctChange: 50,
    });
  });

  it('detects search degradation cleanly on the real sanitized service-usage.json dataset', () => {
    const dataPath = path.resolve(__dirname, '../../../data/service-usage.json');
    const raw = JSON.parse(fs.readFileSync(dataPath, 'utf-8')) as unknown[];
    const { records } = sanitizeUsageDataset(raw);

    const maxDate = records.reduce(
      (max, r) => (r.recordedDate > max ? r.recordedDate : max),
      '',
    );
    const cutoff = new Date(Date.parse(`${maxDate}T00:00:00Z`) - 2 * 86_400_000)
      .toISOString()
      .slice(0, 10);

    const agg = (subset: typeof records): ServiceWindowStats[] => {
      const map = new Map<string, typeof records>();
      for (const r of subset) {
        const arr = map.get(r.serviceName) ?? [];
        arr.push(r);
        map.set(r.serviceName, arr);
      }
      return Array.from(map.entries()).map(([serviceName, rows]) => {
        const dates = new Set(rows.map((r) => r.recordedDate));
        const errRows = rows.filter((r) => r.errors !== null && r.requests !== null);
        const errReq = errRows.reduce((s, r) => s + (r.requests ?? 0), 0);
        const errs = errRows.reduce((s, r) => s + (r.errors ?? 0), 0);
        const p95Rows = rows.filter((r) => r.p95Ms !== null && r.requests !== null);
        const p95Req = p95Rows.reduce((s, r) => s + (r.requests ?? 0), 0);
        const p95Num = p95Rows.reduce((s, r) => s + (r.p95Ms ?? 0) * (r.requests ?? 0), 0);
        const spend = rows.reduce((s, r) => s + (r.costUsd ?? 0), 0);
        const reqs = rows.reduce((s, r) => s + (r.requests ?? 0), 0);
        return {
          serviceName,
          dayCount: dates.size,
          requests: reqs,
          errors: errs,
          errorRatePct: errReq > 0 ? (errs / errReq) * 100 : null,
          weightedP95Ms: p95Req > 0 ? p95Num / p95Req : null,
          totalSpendUsd: spend,
        };
      });
    };

    const alerts = detectDegradations(
      agg(records.filter((r) => r.recordedDate < cutoff)),
      agg(records.filter((r) => r.recordedDate >= cutoff)),
    );

    expect(alerts.length).toBe(2);
    expect(alerts.every((a) => a.service === 'search')).toBe(true);
    expect(alerts.map((a) => a.metric).sort()).toEqual([
      'error_rate',
      'p95_latency',
    ]);
  });
});
