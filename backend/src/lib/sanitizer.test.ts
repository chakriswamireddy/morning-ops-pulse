import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseStrictDate, sanitizeUsageDataset } from './sanitizer';

describe('parseStrictDate', () => {
  it('accepts valid YYYY-MM-DD dates with surrounding whitespace', () => {
    expect(parseStrictDate(' 2026-10-19 ')).toBe('2026-10-19');
  });

  it('rejects impossible calendar dates and malformed strings', () => {
    expect(parseStrictDate('2026-02-30')).toBeNull();
    expect(parseStrictDate('2026-13-01')).toBeNull();
    expect(parseStrictDate('10/19/2026')).toBeNull();
    expect(parseStrictDate(null)).toBeNull();
    expect(parseStrictDate(20261019)).toBeNull();
  });
});

describe('sanitizeUsageDataset', () => {
  it('normalizes service and region identifiers and handles missing region', () => {
    const result = sanitizeUsageDataset([
      {
        date: '2026-10-01',
        service: ' Search ',
        region: 'AP-SOUTHEAST-1 ',
        requests: 1000,
        errors: 10,
        p95_ms: 120,
        cost_usd: 15.5,
      },
      {
        date: '2026-10-02',
        service: 'auth-api',
        region: null,
        requests: 500,
        errors: 1,
        p95_ms: 80,
        cost_usd: 5.25,
      },
    ]);

    expect(result.records).toHaveLength(2);
    expect(result.records[0]).toMatchObject({
      serviceName: 'search',
      region: 'ap-southeast-1',
      dataQualityFlags: ['identifier_normalized'],
    });
    expect(result.records[1]).toMatchObject({
      serviceName: 'auth-api',
      region: 'unknown',
      dataQualityFlags: ['missing_region'],
    });
  });

  it('coerces null, empty, N/A, NaN, and negative values to null with explicit flags', () => {
    const result = sanitizeUsageDataset([
      {
        date: '2026-10-05',
        service: 'media-resize',
        region: 'us-east-1',
        requests: 56975,
        errors: 'N/A',
        p95_ms: null,
        cost_usd: -130.28,
      },
      {
        date: '2026-10-06',
        service: 'reports',
        region: 'eu-west-1',
        requests: '',
        errors: Number.NaN,
        p95_ms: 'NaN',
        cost_usd: '12.345',
      },
    ]);

    expect(result.records[0]).toMatchObject({
      requests: 56975,
      errors: null,
      p95Ms: null,
      costUsd: null,
      dataQualityFlags: ['missing_metric', 'negative_value'],
    });
    expect(result.records[1]).toMatchObject({
      requests: null,
      errors: null,
      p95Ms: null,
      costUsd: 12.345,
      dataQualityFlags: ['missing_metric'],
    });
  });

  it('keeps errors > requests visible and tags errors_exceed_requests', () => {
    const result = sanitizeUsageDataset([
      {
        date: '2026-10-07',
        service: 'ledger',
        region: 'ap-south-1',
        requests: 100,
        errors: 150,
        p95_ms: 90,
        cost_usd: 10,
      },
    ]);

    expect(result.records[0]).toMatchObject({
      requests: 100,
      errors: 150,
      dataQualityFlags: ['errors_exceed_requests'],
    });
  });

  it('deduplicates records by (date, service, region), preferring higher completeness and merging non-null fields', () => {
    const result = sanitizeUsageDataset([
      {
        date: '2026-10-12',
        service: 'payments-api',
        region: 'ap-south-1',
        requests: 92895,
        errors: null,
        p95_ms: 167,
        cost_usd: 92.04,
      },
      {
        date: '2026-10-12',
        service: 'payments-api',
        region: 'ap-south-1',
        requests: 92895,
        errors: 280,
        p95_ms: null,
        cost_usd: 92.04,
      },
      {
        date: '2026-10-19',
        service: 'payments-api',
        region: 'ap-south-1',
        requests: 95398,
        errors: 445,
        p95_ms: 183,
        cost_usd: 96.98,
      },
      {
        date: '2026-10-19',
        service: 'Payments-API',
        region: 'ap-south-1',
        requests: 588035,
        errors: 737,
        p95_ms: 46,
        cost_usd: 147.03,
      },
    ]);

    expect(result.records).toHaveLength(2);
    expect(result.records[0]).toMatchObject({
      recordedDate: '2026-10-12',
      requests: 92895,
      errors: 280,
      p95Ms: 167,
      costUsd: 92.04,
      dataQualityFlags: ['duplicate_resolved'],
    });
    expect(result.records[1]).toMatchObject({
      recordedDate: '2026-10-19',
      serviceName: 'payments-api',
      requests: 95398,
      errors: 445,
      p95Ms: 183,
      costUsd: 96.98,
      dataQualityFlags: ['duplicate_resolved', 'identifier_normalized'],
    });
  });

  it('quarantines rows with unparseable dates or missing service names', () => {
    const result = sanitizeUsageDataset([
      {
        date: 'not-a-date',
        service: 'search',
        region: 'ap-southeast-1',
        requests: 100,
        errors: 1,
        p95_ms: 50,
        cost_usd: 1,
      },
      {
        date: '2026-10-01',
        service: '   ',
        region: 'ap-south-1',
        requests: 100,
        errors: 1,
        p95_ms: 50,
        cost_usd: 1,
      },
    ]);

    expect(result.records).toHaveLength(0);
    expect(result.quarantined).toHaveLength(2);
    expect(result.audit.droppedRowCount).toBe(2);
  });

  it('sanitizes the provided data/service-usage.json dataset with exact expected anomaly counts', () => {
    const dataPath = path.resolve(__dirname, '../../../data/service-usage.json');
    const raw = JSON.parse(fs.readFileSync(dataPath, 'utf-8')) as unknown[];

    const result = sanitizeUsageDataset(raw);

    expect(result.audit.rawRowCount).toBe(241);
    expect(result.audit.loadedRowCount).toBe(239);
    expect(result.audit.droppedRowCount).toBe(0);
    expect(result.audit.flaggedRowCount).toBe(5);
    expect(result.audit.notes.flagCounts).toEqual({
      duplicate_resolved: 2,
      identifier_normalized: 1,
      missing_metric: 2,
      negative_value: 1,
    });

    const negativeSearch = result.records.find(
      (r) => r.recordedDate === '2026-10-09' && r.serviceName === 'search',
    );
    expect(negativeSearch?.costUsd).toBeNull();
    expect(negativeSearch?.dataQualityFlags).toContain('negative_value');

    const paymentsOct19 = result.records.find(
      (r) => r.recordedDate === '2026-10-19' && r.serviceName === 'payments-api',
    );
    expect(paymentsOct19?.requests).toBe(95398);
    expect(paymentsOct19?.dataQualityFlags).toContain('duplicate_resolved');
  });
});
