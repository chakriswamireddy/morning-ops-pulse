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

export interface AuditNotes {
  flagCounts?: Record<string, number>;
  duplicateDetails?: Array<{
    key: string;
    rawServices: string[];
    resolution: string;
  }>;
  quarantinedRows?: Array<{
    index: number;
    reason: string;
  }>;
  anomalyDetails?: Array<{
    recordedDate: string;
    serviceName: string;
    region: string;
    flags: string[];
  }>;
}

export interface IngestionAuditInfo {
  id: number;
  rawRowCount: number;
  loadedRowCount: number;
  droppedRowCount: number;
  flaggedRowCount: number;
  notes: AuditNotes;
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

export interface DashboardFilters {
  service: string;
  startDate: string;
  endDate: string;
  search: string;
}
