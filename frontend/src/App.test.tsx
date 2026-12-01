import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import type { DashboardResponse } from './types';

const MOCK_PAYLOAD: DashboardResponse = {
  meta: {
    datasetMinDate: '2026-10-01',
    datasetMaxDate: '2026-10-30',
    appliedStartDate: '2026-10-01',
    appliedEndDate: '2026-10-30',
    availableServices: ['auth-api', 'search'],
    windowDays: 30,
  },
  kpis: {
    errorRatePct: { value: 0.65, previousValue: null, deltaPct: null },
    weightedP95Ms: { value: 215.4, previousValue: 180.0, deltaPct: 19.7 },
    totalSpendUsd: { value: 12450.75, previousValue: 13000.0, deltaPct: -4.2 },
    costPerMillionReqs: { value: 295.1, previousValue: 310.0, deltaPct: -4.8 },
    totalRequests: 42190000,
    totalErrors: 274235,
  },
  alerts: [
    {
      service: 'search',
      metric: 'error_rate',
      baselineValue: 0.89,
      recentValue: 3.1,
      pctChange: 248.3,
      ratioChange: 3.48,
      summary:
        'search error rate rose from 0.89% to 3.10% (+248%) over the last 3 days',
    },
  ],
  dailySeries: [
    {
      date: '2026-10-29',
      requests: 1400000,
      errors: 11200,
      errorRatePct: 0.8,
      weightedP95Ms: 240,
      totalSpendUsd: 420.5,
    },
    {
      date: '2026-10-30',
      requests: 1500000,
      errors: 15000,
      errorRatePct: 1.0,
      weightedP95Ms: 280,
      totalSpendUsd: 445.0,
    },
  ],
  services: [
    {
      serviceName: 'search',
      regions: ['ap-southeast-1'],
      regionBreakdown: [
        {
          region: 'ap-southeast-1',
          requests: 6897000,
          errors: 75000,
          errorRatePct: 1.09,
          weightedP95Ms: 421,
          totalSpendUsd: 3340.12,
          costPerMillionReqs: 484.29,
          rowCount: 30,
          flaggedRowCount: 1,
          dataQualityFlags: ['negative_value'],
        },
      ],
      requests: 6897000,
      errors: 75000,
      errorRatePct: 1.09,
      weightedP95Ms: 421,
      totalSpendUsd: 3340.12,
      costPerMillionReqs: 484.29,
      rowCount: 30,
      flaggedRowCount: 1,
      dataQualityFlags: ['negative_value'],
    },
    {
      serviceName: 'auth-api',
      regions: ['ap-south-1'],
      regionBreakdown: [
        {
          region: 'ap-south-1',
          requests: 4700000,
          errors: 9800,
          errorRatePct: 0.21,
          weightedP95Ms: 97,
          totalSpendUsd: 1080.5,
          costPerMillionReqs: 229.89,
          rowCount: 30,
          flaggedRowCount: 1,
          dataQualityFlags: ['missing_metric'],
        },
      ],
      requests: 4700000,
      errors: 9800,
      errorRatePct: 0.21,
      weightedP95Ms: 97,
      totalSpendUsd: 1080.5,
      costPerMillionReqs: 229.89,
      rowCount: 30,
      flaggedRowCount: 1,
      dataQualityFlags: ['missing_metric'],
    },
  ],
  audit: {
    id: 1,
    rawRowCount: 241,
    loadedRowCount: 239,
    droppedRowCount: 0,
    flaggedRowCount: 5,
    notes: {
      flagCounts: {
        negative_value: 1,
        missing_metric: 2,
        duplicate_resolved: 2,
      },
      anomalyDetails: [
        {
          recordedDate: '2026-10-09',
          serviceName: 'search',
          region: 'ap-southeast-1',
          flags: ['negative_value'],
        },
      ],
    },
    ingestedAt: '2026-12-01T09:00:00.000Z',
  },
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Morning Operations Pulse Dashboard', () => {
  it('renders KPIs, alert banner, trend chart controls, service breakdown, and audit popover', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => MOCK_PAYLOAD,
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    expect(
      await screen.findByText('Morning Operations Pulse'),
    ).toBeInTheDocument();

    // KPI values
    expect(screen.getByText('0.65%')).toBeInTheDocument();
    expect(screen.getByText('215 ms')).toBeInTheDocument();
    expect(screen.getByText('$12,450.75')).toBeInTheDocument();
    expect(screen.getByText(/\$295\.10 \/ 1M reqs/)).toBeInTheDocument();

    // Audit pill expands details
    const auditBtn = screen.getByRole('button', {
      name: /239\/241 rows · 5 sanitized/i,
    });
    fireEvent.click(auditBtn);
    expect(
      screen.getByRole('dialog', { name: /Data quality audit details/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('241')).toBeInTheDocument();
    expect(screen.getByText('239')).toBeInTheDocument();

    // Chart metric toggle switches active pressed state
    const latencyToggle = screen.getByRole('button', {
      name: 'P95 Latency ms',
    });
    fireEvent.click(latencyToggle);
    expect(latencyToggle).toHaveAttribute('aria-pressed', 'true');

    // Expand regional breakdown for search
    fireEvent.click(
      screen.getByRole('button', { name: 'Toggle regions for search' }),
    );
    expect(screen.getByText(/↳ ap-southeast-1/)).toBeInTheDocument();

    // 1-click Focus Service button updates query parameter
    fireEvent.click(screen.getByRole('button', { name: /Focus Service/i }));
    await waitFor(() => {
      const urls = fetchMock.mock.calls.map((c) => String(c[0]));
      expect(urls.some((u) => u.includes('service=search'))).toBe(true);
    });

    // Last 7D preset computes 2026-10-24 .. 2026-10-30
    fireEvent.click(screen.getByRole('button', { name: 'Last 7D' }));
    await waitFor(() => {
      const urls = fetchMock.mock.calls.map((c) => String(c[0]));
      expect(
        urls.some(
          (u) =>
            u.includes('startDate=2026-10-24') &&
            u.includes('endDate=2026-10-30'),
        ),
      ).toBe(true);
    });
  });
});
