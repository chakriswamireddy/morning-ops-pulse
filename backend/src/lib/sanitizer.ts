export type DataQualityFlag =
  | 'missing_region'
  | 'duplicate_resolved'
  | 'missing_metric'
  | 'negative_value'
  | 'errors_exceed_requests'
  | 'identifier_normalized';

export interface RawUsageRow {
  date?: unknown;
  service?: unknown;
  region?: unknown;
  requests?: unknown;
  errors?: unknown;
  p95_ms?: unknown;
  cost_usd?: unknown;
}

export interface SanitizedUsageRecord {
  recordedDate: string;
  serviceName: string;
  region: string;
  requests: number | null;
  errors: number | null;
  p95Ms: number | null;
  costUsd: number | null;
  dataQualityFlags: DataQualityFlag[];
}

export interface QuarantinedRecord {
  index: number;
  reason: string;
  raw: unknown;
}

export interface DuplicateResolutionDetail {
  key: string;
  rawServices: string[];
  resolution: string;
}

export interface AnomalyDetail {
  recordedDate: string;
  serviceName: string;
  region: string;
  flags: DataQualityFlag[];
}

export interface IngestionAuditSummary {
  rawRowCount: number;
  loadedRowCount: number;
  droppedRowCount: number;
  flaggedRowCount: number;
  notes: {
    flagCounts: Record<string, number>;
    duplicateDetails: DuplicateResolutionDetail[];
    quarantinedRows: QuarantinedRecord[];
    anomalyDetails: AnomalyDetail[];
  };
}

export interface SanitizationResult {
  records: SanitizedUsageRecord[];
  quarantined: QuarantinedRecord[];
  audit: IngestionAuditSummary;
}

const MISSING_SENTINELS = new Set(['', 'n/a', 'nan', 'null', 'undefined']);

function isNullishSentinel(value: unknown): boolean {
  if (value === null || value === undefined) {
    return true;
  }
  if (typeof value === 'string') {
    return MISSING_SENTINELS.has(value.trim().toLowerCase());
  }
  return false;
}

/**
 * Validates and normalizes a date string to strict YYYY-MM-DD.
 * Returns null if missing, malformed, or not a real calendar date.
 */
export function parseStrictDate(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }
  return trimmed;
}

function sanitizeMetric(
  value: unknown,
  isInteger: boolean,
): { value: number | null; flag: 'missing_metric' | 'negative_value' | null } {
  if (isNullishSentinel(value)) {
    return { value: null, flag: 'missing_metric' };
  }

  let numeric: number;
  if (typeof value === 'number') {
    numeric = value;
  } else if (typeof value === 'string') {
    numeric = Number(value.trim());
  } else {
    return { value: null, flag: 'missing_metric' };
  }

  if (!Number.isFinite(numeric)) {
    return { value: null, flag: 'missing_metric' };
  }

  if (numeric < 0) {
    return { value: null, flag: 'negative_value' };
  }

  const normalized = isInteger
    ? Math.round(numeric)
    : Math.round(numeric * 10000) / 10000;

  return { value: normalized, flag: null };
}

function metricCompleteness(record: SanitizedUsageRecord): number {
  let count = 0;
  if (record.requests !== null) count += 1;
  if (record.errors !== null) count += 1;
  if (record.p95Ms !== null) count += 1;
  if (record.costUsd !== null) count += 1;
  return count;
}

function addFlag(flags: Set<DataQualityFlag>, flag: DataQualityFlag): void {
  flags.add(flag);
}

/**
 * Cleans and deduplicates raw service usage telemetry records into database-ready rows
 * plus transparent audit metadata.
 */
export function sanitizeUsageDataset(rawRows: unknown[]): SanitizationResult {
  const quarantined: QuarantinedRecord[] = [];
  const byKey = new Map<
    string,
    {
      record: SanitizedUsageRecord;
      canonicalScore: number;
      rawServices: Set<string>;
      duplicateCount: number;
    }
  >();

  for (let i = 0; i < rawRows.length; i += 1) {
    const raw = rawRows[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      quarantined.push({ index: i, reason: 'invalid_row_object', raw });
      continue;
    }

    const row = raw as RawUsageRow;
    const recordedDate = parseStrictDate(row.date);
    if (!recordedDate) {
      quarantined.push({ index: i, reason: 'invalid_date', raw });
      continue;
    }

    if (typeof row.service !== 'string' || row.service.trim().length === 0) {
      quarantined.push({ index: i, reason: 'missing_service', raw });
      continue;
    }

    const rawServiceStr = row.service;
    const serviceName = rawServiceStr.trim().toLowerCase();
    const flags = new Set<DataQualityFlag>();
    let canonicalScore = rawServiceStr === serviceName ? 1 : 0;

    if (rawServiceStr !== serviceName) {
      addFlag(flags, 'identifier_normalized');
    }

    let region: string;
    if (typeof row.region === 'string' && !isNullishSentinel(row.region)) {
      const rawRegionStr = row.region;
      region = rawRegionStr.trim().toLowerCase();
      if (rawRegionStr !== region) {
        addFlag(flags, 'identifier_normalized');
      } else {
        canonicalScore += 1;
      }
    } else {
      region = 'unknown';
      addFlag(flags, 'missing_region');
    }

    const reqRes = sanitizeMetric(row.requests, true);
    const errRes = sanitizeMetric(row.errors, true);
    const p95Res = sanitizeMetric(row.p95_ms, true);
    const costRes = sanitizeMetric(row.cost_usd, false);

    for (const metricFlag of [reqRes.flag, errRes.flag, p95Res.flag, costRes.flag]) {
      if (metricFlag) {
        addFlag(flags, metricFlag);
      }
    }

    if (
      reqRes.value !== null &&
      errRes.value !== null &&
      errRes.value > reqRes.value
    ) {
      addFlag(flags, 'errors_exceed_requests');
    }

    const candidate: SanitizedUsageRecord = {
      recordedDate,
      serviceName,
      region,
      requests: reqRes.value,
      errors: errRes.value,
      p95Ms: p95Res.value,
      costUsd: costRes.value,
      dataQualityFlags: Array.from(flags).sort(),
    };

    const key = `${recordedDate}|${serviceName}|${region}`;
    const existingEntry = byKey.get(key);

    if (!existingEntry) {
      byKey.set(key, {
        record: candidate,
        canonicalScore,
        rawServices: new Set([rawServiceStr]),
        duplicateCount: 0,
      });
      continue;
    }

    existingEntry.rawServices.add(rawServiceStr);
    existingEntry.duplicateCount += 1;

    const existingCompleteness = metricCompleteness(existingEntry.record);
    const candidateCompleteness = metricCompleteness(candidate);

    // Prefer higher completeness; on tie prefer canonical lowercase/first-seen record.
    const chooseCandidate =
      candidateCompleteness > existingCompleteness ||
      (candidateCompleteness === existingCompleteness &&
        canonicalScore > existingEntry.canonicalScore);

    const primary = chooseCandidate ? candidate : existingEntry.record;
    const secondary = chooseCandidate ? existingEntry.record : candidate;

    const mergedRequests = primary.requests ?? secondary.requests;
    const mergedErrors = primary.errors ?? secondary.errors;
    const mergedP95Ms = primary.p95Ms ?? secondary.p95Ms;
    const mergedCostUsd = primary.costUsd ?? secondary.costUsd;

    const mergedFlags = new Set<DataQualityFlag>([
      ...primary.dataQualityFlags,
      ...secondary.dataQualityFlags,
      'duplicate_resolved',
    ]);

    // Re-evaluate missing_metric and errors_exceed_requests after non-null field merge,
    // while preserving negative_value / missing_region / identifier_normalized history.
    if (
      mergedRequests !== null &&
      mergedErrors !== null &&
      mergedP95Ms !== null &&
      mergedCostUsd !== null
    ) {
      mergedFlags.delete('missing_metric');
    }
    if (
      mergedRequests !== null &&
      mergedErrors !== null &&
      mergedErrors > mergedRequests
    ) {
      mergedFlags.add('errors_exceed_requests');
    } else {
      mergedFlags.delete('errors_exceed_requests');
    }

    existingEntry.record = {
      ...primary,
      requests: mergedRequests,
      errors: mergedErrors,
      p95Ms: mergedP95Ms,
      costUsd: mergedCostUsd,
      dataQualityFlags: Array.from(mergedFlags).sort(),
    };
    if (chooseCandidate) {
      existingEntry.canonicalScore = canonicalScore;
    }
  }

  const records = Array.from(byKey.values()).map((entry) => entry.record);
  records.sort((a, b) =>
    a.recordedDate === b.recordedDate
      ? a.serviceName.localeCompare(b.serviceName) || a.region.localeCompare(b.region)
      : a.recordedDate.localeCompare(b.recordedDate),
  );

  const flagCounts: Record<string, number> = {};
  const anomalyDetails: AnomalyDetail[] = [];
  let flaggedRowCount = 0;

  for (const rec of records) {
    if (rec.dataQualityFlags.length > 0) {
      flaggedRowCount += 1;
      anomalyDetails.push({
        recordedDate: rec.recordedDate,
        serviceName: rec.serviceName,
        region: rec.region,
        flags: rec.dataQualityFlags,
      });
      for (const flag of rec.dataQualityFlags) {
        flagCounts[flag] = (flagCounts[flag] ?? 0) + 1;
      }
    }
  }

  const duplicateDetails: DuplicateResolutionDetail[] = [];
  for (const [key, entry] of byKey.entries()) {
    if (entry.duplicateCount > 0) {
      duplicateDetails.push({
        key,
        rawServices: Array.from(entry.rawServices),
        resolution:
          entry.rawServices.size > 1
            ? 'Kept canonical/more-complete record after identifier normalization'
            : 'Deduplicated identical/repeated tuple',
      });
    }
  }

  return {
    records,
    quarantined,
    audit: {
      rawRowCount: rawRows.length,
      loadedRowCount: records.length,
      droppedRowCount: quarantined.length,
      flaggedRowCount,
      notes: {
        flagCounts,
        duplicateDetails,
        quarantinedRows: quarantined,
        anomalyDetails,
      },
    },
  };
}
