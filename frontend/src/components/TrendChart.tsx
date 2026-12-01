import { useId, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DailyPoint } from '../types';

export type TrendMetricKey = 'errorRatePct' | 'weightedP95Ms' | 'totalSpendUsd';

interface TrendChartProps {
  dailySeries: DailyPoint[];
  activeService: string;
}

const METRIC_META: Record<
  TrendMetricKey,
  {
    label: string;
    color: string;
    format: (v: number) => string;
  }
> = {
  errorRatePct: {
    label: 'Error Rate %',
    color: '#f43f5e',
    format: (v) => `${v.toFixed(2)}%`,
  },
  weightedP95Ms: {
    label: 'P95 Latency ms',
    color: '#f59e0b',
    format: (v) => `${Math.round(v)} ms`,
  },
  totalSpendUsd: {
    label: 'Spend $',
    color: '#38bdf8',
    format: (v) => `$${v.toFixed(2)}`,
  },
};

function formatCompactRequests(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(value);
}

interface ChartTooltipProps {
  active?: boolean;
  label?: string;
  payload?: Array<{
    dataKey?: string;
    value?: number | null;
  }>;
  metricMeta: (typeof METRIC_META)[TrendMetricKey];
  metricKey: TrendMetricKey;
}

function CustomTooltip({
  active,
  label,
  payload,
  metricMeta,
  metricKey,
}: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;

  const metricEntry = payload.find((p) => p.dataKey === metricKey);
  const reqEntry = payload.find((p) => p.dataKey === 'requests');

  return (
    <div className="rounded-lg border border-white/[0.1] bg-[#131b2b]/95 px-3 py-2 text-xs shadow-xl backdrop-blur">
      <div className="mb-1 font-mono text-[11px] font-medium text-slate-400">
        {label}
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="flex items-center gap-1.5 text-slate-300">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: metricMeta.color }}
          />
          {metricMeta.label}
        </span>
        <span className="font-mono font-semibold tabular-nums text-slate-50">
          {metricEntry?.value !== null && metricEntry?.value !== undefined
            ? metricMeta.format(Number(metricEntry.value))
            : '—'}
        </span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-4">
        <span className="flex items-center gap-1.5 text-slate-400">
          <span className="h-2 w-2 rounded-sm bg-slate-500/50" />
          Requests
        </span>
        <span className="font-mono tabular-nums text-slate-300">
          {reqEntry?.value !== undefined
            ? new Intl.NumberFormat('en-US').format(Number(reqEntry.value))
            : '—'}
        </span>
      </div>
    </div>
  );
}

export function TrendChart({ dailySeries, activeService }: TrendChartProps) {
  const [metric, setMetric] = useState<TrendMetricKey>('errorRatePct');
  const gradientId = useId();
  const meta = METRIC_META[metric];

  return (
    <section
      aria-label="Daily operational trend"
      className="rounded-xl border border-white/[0.08] bg-[#0f1623] px-5 py-4"
    >
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            Daily Trend ·{' '}
            <span className="font-mono text-slate-300">
              {activeService || 'fleet'}
            </span>
          </h2>
          <p className="text-xs text-slate-400">
            {meta.label} overlaid against daily request volume
          </p>
        </div>

        <div
          role="group"
          aria-label="Chart metric selector"
          className="inline-flex shrink-0 rounded-lg border border-white/[0.06] bg-[#090d16] p-0.5"
        >
          {(Object.keys(METRIC_META) as TrendMetricKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setMetric(key)}
              aria-pressed={metric === key}
              className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                metric === key
                  ? 'bg-slate-800 text-slate-50 shadow-sm ring-1 ring-white/[0.08]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {METRIC_META[key].label}
            </button>
          ))}
        </div>
      </div>

      {dailySeries.length === 0 ? (
        <div className="flex h-[280px] items-center justify-center rounded-lg border border-dashed border-white/[0.08] text-xs text-slate-500">
          No daily telemetry points match the current filters.
        </div>
      ) : (
        <div className="h-[280px] w-full">
          <ResponsiveContainer width="100%" height={280}>
            <ComposedChart
              data={dailySeries}
              margin={{ top: 8, right: 8, left: 0, bottom: 2 }}
            >
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={meta.color} stopOpacity={0.25} />
                  <stop offset="95%" stopColor={meta.color} stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="rgba(148, 163, 184, 0.1)"
                vertical={false}
              />
              <XAxis
                dataKey="date"
                tickFormatter={(d: string) => d.slice(5)}
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={{ stroke: 'rgba(148, 163, 184, 0.16)' }}
                tickLine={false}
              />
              <YAxis
                yAxisId="left"
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v: number) =>
                  metric === 'errorRatePct'
                    ? `${v.toFixed(1)}%`
                    : metric === 'totalSpendUsd'
                      ? `$${Math.round(v)}`
                      : `${Math.round(v)}`
                }
                width={48}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={formatCompactRequests}
                width={44}
              />
              <Tooltip
                cursor={{ stroke: 'rgba(148, 163, 184, 0.25)', strokeWidth: 1 }}
                content={
                  <CustomTooltip metricMeta={meta} metricKey={metric} />
                }
              />
              <Bar
                yAxisId="right"
                dataKey="requests"
                name="requests"
                fill="#64748b"
                fillOpacity={0.18}
                radius={[3, 3, 0, 0]}
                barSize={14}
              />
              <Area
                yAxisId="left"
                type="monotone"
                dataKey={metric}
                name={meta.label}
                stroke={meta.color}
                strokeWidth={2.25}
                fill={`url(#${gradientId})`}
                dot={false}
                activeDot={{
                  r: 4.5,
                  stroke: '#0f1623',
                  strokeWidth: 2,
                  fill: meta.color,
                }}
                connectNulls={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
