import type { Pool } from 'pg';
import { parseStrictDate } from '../lib/sanitizer';

export interface DashboardQuery {
  service?: string;
  startDate?: string;
  endDate?: string;
  search?: string;
}

export interface KpiMetric {
  value: number | null;
  previousValue: number | null;
  deltaPct: number | null;
}

export interface DashboardKpis {
  errorRatePct: KpiMetric;
  weightedP95Ms: KpiMetric;
  totalSpendUsd: KpiMetric;
  costPerMillionReqs: KpiMetric;
  totalRequests: number;
  totalErrors: number;
}

export interface DegradationAlert {
  service: string;
  metric: 'error_rate' | 'p95_latency' | 'daily_spend';
  baselineValue: number;
  recentValue: number;
  pctChange: number;
  ratioChange: number | null;
  summary: string;
}

export interface DailyPoint {
  date: string;
  requests: number;
  errors: number;
  errorRatePct: number | null;
  weightedP95Ms: number | null;
  totalSpendUsd: number;
}

export interface RegionBreakdownRow {
  region: string;
  requests: number;
  errors: number;
  errorRatePct: number | null;
  weightedP95Ms: number | null;
  totalSpendUsd: number;
  costPerMillionReqs: number | null;
  rowCount: number;
  flaggedRowCount: number;
  dataQualityFlags: string[];
}

export interface ServiceBreakdownRow {
  serviceName: string;
  regions: string[];
  regionBreakdown: RegionBreakdownRow[];
  requests: number;
  errors: number;
  errorRatePct: number | null;
  weightedP95Ms: number | null;
  totalSpendUsd: number;
  costPerMillionReqs: number | null;
  rowCount: number;
  flaggedRowCount: number;
  dataQualityFlags: string[];
}

export interface IngestionAuditInfo {
  id: number;
  rawRowCount: number;
  loadedRowCount: number;
  droppedRowCount: number;
  flaggedRowCount: number;
  notes: Record<string, unknown>;
  ingestedAt: string;
}

export interface DashboardResponse {
  meta: {
    datasetMinDate: string | null;
    datasetMaxDate: string | null;
    appliedStartDate: string | null;
    appliedEndDate: string | null;
    availableServices: string[];
    windowDays: number;
  };
  kpis: DashboardKpis;
  alerts: DegradationAlert[];
  dailySeries: DailyPoint[];
  services: ServiceBreakdownRow[];
  audit: IngestionAuditInfo | null;
}

export interface ServiceWindowStats {
  serviceName: string;
  dayCount: number;
  requests: number;
  errors: number;
  errorRatePct: number | null;
  weightedP95Ms: number | null;
  totalSpendUsd: number;
}

interface AggregateRow {
  requests: string | number | null;
  err_requests: string | number | null;
  errors: string | number | null;
  p95_weighted_num: string | number | null;
  p95_requests: string | number | null;
  total_spend: string | number | null;
  spend_requests: string | number | null;
}

function toNum(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundTo(value: number | null, decimals: number): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function computeDeltaPct(
  current: number | null,
  previous: number | null,
): number | null {
  if (current === null || previous === null || previous === 0) {
    return null;
  }
  return roundTo(((current - previous) / Math.abs(previous)) * 100, 1);
}

/**
 * Computes an equal-length prior date window immediately preceding [startDate, endDate].
 */
export function computePriorWindow(
  startDate: string,
  endDate: string,
): { prevStartDate: string; prevEndDate: string; windowDays: number } {
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  const dayMs = 86_400_000;
  const windowDays = Math.max(1, Math.round((endMs - startMs) / dayMs) + 1);
  const prevEndMs = startMs - dayMs;
  const prevStartMs = prevEndMs - (windowDays - 1) * dayMs;

  return {
    prevStartDate: new Date(prevStartMs).toISOString().slice(0, 10),
    prevEndDate: new Date(prevEndMs).toISOString().slice(0, 10),
    windowDays,
  };
}

function computePeriodMetrics(row: AggregateRow | undefined): {
  errorRatePct: number | null;
  weightedP95Ms: number | null;
  totalSpendUsd: number | null;
  costPerMillionReqs: number | null;
  totalRequests: number;
  totalErrors: number;
} {
  if (!row) {
    return {
      errorRatePct: null,
      weightedP95Ms: null,
      totalSpendUsd: null,
      costPerMillionReqs: null,
      totalRequests: 0,
      totalErrors: 0,
    };
  }

  const totalRequests = toNum(row.requests);
  const errRequests = toNum(row.err_requests);
  const totalErrors = toNum(row.errors);
  const p95Num = toNum(row.p95_weighted_num);
  const p95Requests = toNum(row.p95_requests);
  const totalSpend = row.total_spend === null ? null : toNum(row.total_spend);
  const spendRequests = toNum(row.spend_requests);

  const errorRatePct =
    errRequests > 0 ? roundTo((totalErrors / errRequests) * 100, 2) : null;
  const weightedP95Ms =
    p95Requests > 0 ? roundTo(p95Num / p95Requests, 1) : null;
  const costPerMillionReqs =
    totalSpend !== null && spendRequests > 0
      ? roundTo(totalSpend / (spendRequests / 1_000_000), 2)
      : null;

  return {
    errorRatePct,
    weightedP95Ms,
    totalSpendUsd: roundTo(totalSpend, 2),
    costPerMillionReqs,
    totalRequests,
    totalErrors,
  };
}

/**
 * Evaluates 3-day recent vs. baseline stats per service and returns structured degradation alerts.
 */
export function detectDegradations(
  baselines: ServiceWindowStats[],
  recents: ServiceWindowStats[],
): DegradationAlert[] {
  const baselineByService = new Map(
    baselines.map((b) => [b.serviceName, b]),
  );
  const alerts: DegradationAlert[] = [];

  for (const recent of recents) {
    const base = baselineByService.get(recent.serviceName);
    if (!base || base.dayCount === 0 || recent.dayCount === 0) {
      continue;
    }

    // 1. Error rate spike: >= 1.5x AND recent error rate >= 0.5%
    if (
      base.errorRatePct !== null &&
      base.errorRatePct > 0 &&
      recent.errorRatePct !== null &&
      recent.errorRatePct >= 0.5
    ) {
      const ratio = recent.errorRatePct / base.errorRatePct;
      if (ratio >= 1.5) {
        const pctChange = roundTo((ratio - 1) * 100, 1) ?? 0;
        alerts.push({
          service: recent.serviceName,
          metric: 'error_rate',
          baselineValue: roundTo(base.errorRatePct, 2) ?? base.errorRatePct,
          recentValue: roundTo(recent.errorRatePct, 2) ?? recent.errorRatePct,
          pctChange,
          ratioChange: roundTo(ratio, 2),
          summary: `${recent.serviceName} error rate rose from ${base.errorRatePct.toFixed(2)}% to ${recent.errorRatePct.toFixed(2)}% (+${pctChange.toFixed(0)}%) over the last ${recent.dayCount} days`,
        });
      }
    }

    // 2. Weighted P95 latency spike: >= 25%
    if (
      base.weightedP95Ms !== null &&
      base.weightedP95Ms > 0 &&
      recent.weightedP95Ms !== null
    ) {
      const pctChange =
        ((recent.weightedP95Ms - base.weightedP95Ms) / base.weightedP95Ms) * 100;
      if (pctChange >= 25) {
        const roundedPct = roundTo(pctChange, 1) ?? 0;
        alerts.push({
          service: recent.serviceName,
          metric: 'p95_latency',
          baselineValue: roundTo(base.weightedP95Ms, 1) ?? base.weightedP95Ms,
          recentValue: roundTo(recent.weightedP95Ms, 1) ?? recent.weightedP95Ms,
          pctChange: roundedPct,
          ratioChange: roundTo(recent.weightedP95Ms / base.weightedP95Ms, 2),
          summary: `${recent.serviceName} weighted P95 latency climbed from ${Math.round(base.weightedP95Ms)}ms to ${Math.round(recent.weightedP95Ms)}ms (+${roundedPct.toFixed(0)}%) over the last ${recent.dayCount} days`,
        });
      }
    }

    // 3. Daily spend spike: >= 30% without proportional request surge
    const baseDailySpend = base.totalSpendUsd / base.dayCount;
    const recentDailySpend = recent.totalSpendUsd / recent.dayCount;
    const baseDailyReq = base.requests / base.dayCount;
    const recentDailyReq = recent.requests / recent.dayCount;

    if (baseDailySpend > 0) {
      const spendPct =
        ((recentDailySpend - baseDailySpend) / baseDailySpend) * 100;
      const reqPct =
        baseDailyReq > 0
          ? ((recentDailyReq - baseDailyReq) / baseDailyReq) * 100
          : 0;

      // Require spend jump >= 30% AND at least 15 percentage points above traffic growth
      if (spendPct >= 30 && spendPct - reqPct >= 15) {
        const roundedPct = roundTo(spendPct, 1) ?? 0;
        alerts.push({
          service: recent.serviceName,
          metric: 'daily_spend',
          baselineValue: roundTo(baseDailySpend, 2) ?? baseDailySpend,
          recentValue: roundTo(recentDailySpend, 2) ?? recentDailySpend,
          pctChange: roundedPct,
          ratioChange: roundTo(recentDailySpend / baseDailySpend, 2),
          summary: `${recent.serviceName} daily spend jumped from $${baseDailySpend.toFixed(2)} to $${recentDailySpend.toFixed(2)} (+${roundedPct.toFixed(0)}%) without a matching request surge`,
        });
      }
    }
  }

  // Sort most severe/highest percentage jump first, prioritizing error_rate on close calls
  alerts.sort((a, b) => b.pctChange - a.pctChange);
  return alerts;
}

function buildFilterWhere(
  params: {
    startDate: string;
    endDate: string;
    service?: string;
    search?: string;
  },
): { clause: string; values: unknown[] } {
  const conditions: string[] = [
    'recorded_date >= $1::date',
    'recorded_date <= $2::date',
  ];
  const values: unknown[] = [params.startDate, params.endDate];

  if (params.service) {
    values.push(params.service);
    conditions.push(`service_name = $${values.length}`);
  }

  if (params.search) {
    values.push(`%${params.search}%`);
    const idx = values.length;
    conditions.push(`(service_name ILIKE $${idx} OR region ILIKE $${idx})`);
  }

  return {
    clause: conditions.join(' AND '),
    values,
  };
}

const KPI_AGGREGATE_SELECT = `
  COALESCE(SUM(requests), 0) AS requests,
  COALESCE(SUM(CASE WHEN errors IS NOT NULL AND requests IS NOT NULL THEN requests ELSE 0 END), 0) AS err_requests,
  COALESCE(SUM(CASE WHEN errors IS NOT NULL AND requests IS NOT NULL THEN errors ELSE 0 END), 0) AS errors,
  COALESCE(SUM(CASE WHEN p95_ms IS NOT NULL AND requests IS NOT NULL THEN p95_ms::double precision * requests ELSE 0 END), 0) AS p95_weighted_num,
  COALESCE(SUM(CASE WHEN p95_ms IS NOT NULL AND requests IS NOT NULL THEN requests ELSE 0 END), 0) AS p95_requests,
  SUM(cost_usd) AS total_spend,
  COALESCE(SUM(CASE WHEN cost_usd IS NOT NULL AND requests IS NOT NULL THEN requests ELSE 0 END), 0) AS spend_requests
`;

export async function getDashboardData(
  dbPool: Pool,
  query: DashboardQuery,
): Promise<DashboardResponse> {
  const normalizedService = query.service?.trim().toLowerCase() || undefined;
  const normalizedSearch = query.search?.trim() || undefined;

  if (query.startDate && !parseStrictDate(query.startDate)) {
    const err = new Error('Invalid startDate format; expected YYYY-MM-DD');
    (err as Error & { statusCode?: number }).statusCode = 400;
    throw err;
  }
  if (query.endDate && !parseStrictDate(query.endDate)) {
    const err = new Error('Invalid endDate format; expected YYYY-MM-DD');
    (err as Error & { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const metaRes = await dbPool.query<{
    min_date: string | null;
    max_date: string | null;
    services: string[] | null;
  }>(`
    SELECT
      TO_CHAR(MIN(recorded_date), 'YYYY-MM-DD') AS min_date,
      TO_CHAR(MAX(recorded_date), 'YYYY-MM-DD') AS max_date,
      ARRAY(SELECT DISTINCT service_name FROM service_usage_daily ORDER BY service_name) AS services
    FROM service_usage_daily
  `);

  const metaRow = metaRes.rows[0];
  const datasetMinDate = metaRow?.min_date ?? null;
  const datasetMaxDate = metaRow?.max_date ?? null;
  const availableServices = metaRow?.services ?? [];

  const auditRes = await dbPool.query<{
    id: number;
    raw_row_count: number;
    loaded_row_count: number;
    dropped_row_count: number;
    flagged_row_count: number;
    notes: Record<string, unknown>;
    ingested_at: Date | string;
  }>(`
    SELECT id, raw_row_count, loaded_row_count, dropped_row_count, flagged_row_count, notes, ingested_at
    FROM ingestion_audit
    ORDER BY id DESC
    LIMIT 1
  `);

  const auditRow = auditRes.rows[0];
  const audit: IngestionAuditInfo | null = auditRow
    ? {
        id: auditRow.id,
        rawRowCount: auditRow.raw_row_count,
        loadedRowCount: auditRow.loaded_row_count,
        droppedRowCount: auditRow.dropped_row_count,
        flaggedRowCount: auditRow.flagged_row_count,
        notes: auditRow.notes,
        ingestedAt:
          auditRow.ingested_at instanceof Date
            ? auditRow.ingested_at.toISOString()
            : String(auditRow.ingested_at),
      }
    : null;

  if (!datasetMinDate || !datasetMaxDate) {
    return {
      meta: {
        datasetMinDate: null,
        datasetMaxDate: null,
        appliedStartDate: null,
        appliedEndDate: null,
        availableServices,
        windowDays: 0,
      },
      kpis: {
        errorRatePct: { value: null, previousValue: null, deltaPct: null },
        weightedP95Ms: { value: null, previousValue: null, deltaPct: null },
        totalSpendUsd: { value: null, previousValue: null, deltaPct: null },
        costPerMillionReqs: { value: null, previousValue: null, deltaPct: null },
        totalRequests: 0,
        totalErrors: 0,
      },
      alerts: [],
      dailySeries: [],
      services: [],
      audit,
    };
  }

  const appliedStartDate = query.startDate
    ? parseStrictDate(query.startDate)!
    : datasetMinDate;
  const appliedEndDate = query.endDate
    ? parseStrictDate(query.endDate)!
    : datasetMaxDate;

  if (appliedStartDate > appliedEndDate) {
    const err = new Error('startDate cannot be after endDate');
    (err as Error & { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const { prevStartDate, prevEndDate, windowDays } = computePriorWindow(
    appliedStartDate,
    appliedEndDate,
  );

  const currentFilter = buildFilterWhere({
    startDate: appliedStartDate,
    endDate: appliedEndDate,
    service: normalizedService,
    search: normalizedSearch,
  });

  const previousFilter = buildFilterWhere({
    startDate: prevStartDate,
    endDate: prevEndDate,
    service: normalizedService,
    search: normalizedSearch,
  });

  const [
    currentKpiRes,
    previousKpiRes,
    dailyRes,
    regionBreakdownRes,
    degradationRes,
  ] = await Promise.all([
    dbPool.query<AggregateRow>(
      `SELECT ${KPI_AGGREGATE_SELECT} FROM service_usage_daily WHERE ${currentFilter.clause}`,
      currentFilter.values,
    ),
    dbPool.query<AggregateRow>(
      `SELECT ${KPI_AGGREGATE_SELECT} FROM service_usage_daily WHERE ${previousFilter.clause}`,
      previousFilter.values,
    ),
    dbPool.query<AggregateRow & { recorded_date: string }>(
      `SELECT
         TO_CHAR(recorded_date, 'YYYY-MM-DD') AS recorded_date,
         ${KPI_AGGREGATE_SELECT}
       FROM service_usage_daily
       WHERE ${currentFilter.clause}
       GROUP BY recorded_date
       ORDER BY recorded_date ASC`,
      currentFilter.values,
    ),
    dbPool.query<
      AggregateRow & {
        service_name: string;
        region: string;
        row_count: string;
        flagged_row_count: string;
        flags: string[] | null;
      }
    >(
      `SELECT
         service_name,
         region,
         COUNT(*) AS row_count,
         COUNT(*) FILTER (WHERE cardinality(data_quality_flags) > 0) AS flagged_row_count,
         COALESCE(
           ARRAY_AGG(DISTINCT flag) FILTER (WHERE flag IS NOT NULL),
           '{}'
         ) AS flags,
         ${KPI_AGGREGATE_SELECT}
       FROM service_usage_daily
       LEFT JOIN LATERAL unnest(data_quality_flags) AS flag ON TRUE
       WHERE ${currentFilter.clause}
       GROUP BY service_name, region
       ORDER BY service_name ASC, region ASC`,
      currentFilter.values,
    ),
    dbPool.query<
      AggregateRow & {
        service_name: string;
        bucket: 'recent' | 'baseline';
        day_count: string;
      }
    >(
      `WITH recent_cutoff AS (
         SELECT (MAX(recorded_date) - INTERVAL '2 days')::date AS cutoff_date
         FROM service_usage_daily
       )
       SELECT
         s.service_name,
         CASE WHEN s.recorded_date >= rc.cutoff_date THEN 'recent' ELSE 'baseline' END AS bucket,
         COUNT(DISTINCT s.recorded_date) AS day_count,
         ${KPI_AGGREGATE_SELECT}
       FROM service_usage_daily s
       CROSS JOIN recent_cutoff rc
       GROUP BY s.service_name, bucket`,
    ),
  ]);

  const currentStats = computePeriodMetrics(currentKpiRes.rows[0]);
  const previousStats = computePeriodMetrics(previousKpiRes.rows[0]);

  const kpis: DashboardKpis = {
    errorRatePct: {
      value: currentStats.errorRatePct,
      previousValue: previousStats.errorRatePct,
      deltaPct: computeDeltaPct(
        currentStats.errorRatePct,
        previousStats.errorRatePct,
      ),
    },
    weightedP95Ms: {
      value: currentStats.weightedP95Ms,
      previousValue: previousStats.weightedP95Ms,
      deltaPct: computeDeltaPct(
        currentStats.weightedP95Ms,
        previousStats.weightedP95Ms,
      ),
    },
    totalSpendUsd: {
      value: currentStats.totalSpendUsd,
      previousValue: previousStats.totalSpendUsd,
      deltaPct: computeDeltaPct(
        currentStats.totalSpendUsd,
        previousStats.totalSpendUsd,
      ),
    },
    costPerMillionReqs: {
      value: currentStats.costPerMillionReqs,
      previousValue: previousStats.costPerMillionReqs,
      deltaPct: computeDeltaPct(
        currentStats.costPerMillionReqs,
        previousStats.costPerMillionReqs,
      ),
    },
    totalRequests: currentStats.totalRequests,
    totalErrors: currentStats.totalErrors,
  };

  const dailySeries: DailyPoint[] = dailyRes.rows.map((row) => {
    const m = computePeriodMetrics(row);
    return {
      date: row.recorded_date,
      requests: m.totalRequests,
      errors: m.totalErrors,
      errorRatePct: m.errorRatePct,
      weightedP95Ms: m.weightedP95Ms,
      totalSpendUsd: m.totalSpendUsd ?? 0,
    };
  });

  // Roll up regional rows into service rows while preserving per-region details
  const serviceMap = new Map<
    string,
    {
      serviceName: string;
      regions: RegionBreakdownRow[];
      requests: number;
      errRequests: number;
      errors: number;
      p95Num: number;
      p95Requests: number;
      totalSpend: number;
      hasSpend: boolean;
      spendRequests: number;
      rowCount: number;
      flaggedRowCount: number;
      flags: Set<string>;
    }
  >();

  for (const row of regionBreakdownRes.rows) {
    const metrics = computePeriodMetrics(row);
    const regionRow: RegionBreakdownRow = {
      region: row.region,
      requests: metrics.totalRequests,
      errors: metrics.totalErrors,
      errorRatePct: metrics.errorRatePct,
      weightedP95Ms: metrics.weightedP95Ms,
      totalSpendUsd: metrics.totalSpendUsd ?? 0,
      costPerMillionReqs: metrics.costPerMillionReqs,
      rowCount: toNum(row.row_count),
      flaggedRowCount: toNum(row.flagged_row_count),
      dataQualityFlags: row.flags ?? [],
    };

    let svc = serviceMap.get(row.service_name);
    if (!svc) {
      svc = {
        serviceName: row.service_name,
        regions: [],
        requests: 0,
        errRequests: 0,
        errors: 0,
        p95Num: 0,
        p95Requests: 0,
        totalSpend: 0,
        hasSpend: false,
        spendRequests: 0,
        rowCount: 0,
        flaggedRowCount: 0,
        flags: new Set<string>(),
      };
      serviceMap.set(row.service_name, svc);
    }

    svc.regions.push(regionRow);
    svc.requests += toNum(row.requests);
    svc.errRequests += toNum(row.err_requests);
    svc.errors += toNum(row.errors);
    svc.p95Num += toNum(row.p95_weighted_num);
    svc.p95Requests += toNum(row.p95_requests);
    if (row.total_spend !== null) {
      svc.totalSpend += toNum(row.total_spend);
      svc.hasSpend = true;
    }
    svc.spendRequests += toNum(row.spend_requests);
    svc.rowCount += toNum(row.row_count);
    svc.flaggedRowCount += toNum(row.flagged_row_count);
    for (const f of row.flags ?? []) {
      svc.flags.add(f);
    }
  }

  const services: ServiceBreakdownRow[] = Array.from(serviceMap.values()).map(
    (svc) => {
      const errorRatePct =
        svc.errRequests > 0
          ? roundTo((svc.errors / svc.errRequests) * 100, 2)
          : null;
      const weightedP95Ms =
        svc.p95Requests > 0 ? roundTo(svc.p95Num / svc.p95Requests, 1) : null;
      const totalSpendUsd = svc.hasSpend ? roundTo(svc.totalSpend, 2) ?? 0 : 0;
      const costPerMillionReqs =
        svc.hasSpend && svc.spendRequests > 0
          ? roundTo(svc.totalSpend / (svc.spendRequests / 1_000_000), 2)
          : null;

      return {
        serviceName: svc.serviceName,
        regions: svc.regions.map((r) => r.region),
        regionBreakdown: svc.regions,
        requests: svc.requests,
        errors: svc.errors,
        errorRatePct,
        weightedP95Ms,
        totalSpendUsd,
        costPerMillionReqs,
        rowCount: svc.rowCount,
        flaggedRowCount: svc.flaggedRowCount,
        dataQualityFlags: Array.from(svc.flags).sort(),
      };
    },
  );

  // Sort by Error Rate descending (nulls last), tie-break by weightedP95Ms desc
  services.sort((a, b) => {
    const aRate = a.errorRatePct ?? -1;
    const bRate = b.errorRatePct ?? -1;
    if (bRate !== aRate) return bRate - aRate;
    return (b.weightedP95Ms ?? -1) - (a.weightedP95Ms ?? -1);
  });

  const baselines: ServiceWindowStats[] = [];
  const recents: ServiceWindowStats[] = [];
  for (const row of degradationRes.rows) {
    const metrics = computePeriodMetrics(row);
    const stat: ServiceWindowStats = {
      serviceName: row.service_name,
      dayCount: toNum(row.day_count),
      requests: metrics.totalRequests,
      errors: metrics.totalErrors,
      errorRatePct: metrics.errorRatePct,
      weightedP95Ms: metrics.weightedP95Ms,
      totalSpendUsd: metrics.totalSpendUsd ?? 0,
    };
    if (row.bucket === 'recent') {
      recents.push(stat);
    } else {
      baselines.push(stat);
    }
  }

  const alerts = detectDegradations(baselines, recents);

  return {
    meta: {
      datasetMinDate,
      datasetMaxDate,
      appliedStartDate,
      appliedEndDate,
      availableServices,
      windowDays,
    },
    kpis,
    alerts,
    dailySeries,
    services,
    audit,
  };
}
