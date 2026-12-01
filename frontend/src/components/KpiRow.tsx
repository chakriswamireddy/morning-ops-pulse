import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import type { DashboardKpis } from '../types';

interface KpiRowProps {
  kpis: DashboardKpis;
  windowDays: number;
}

function DeltaIndicator({
  deltaPct,
  windowDays,
}: {
  deltaPct: number | null;
  windowDays: number;
}) {
  if (deltaPct === null) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
        <Minus className="h-3 w-3" />
        Full {windowDays}d baseline
      </span>
    );
  }

  const isUp = deltaPct > 0;
  const isFlat = deltaPct === 0;
  const colorClass = isFlat
    ? 'text-slate-400 bg-white/[0.04]'
    : isUp
      ? 'text-rose-300 bg-rose-500/15 ring-1 ring-inset ring-rose-500/25'
      : 'text-emerald-300 bg-emerald-500/15 ring-1 ring-inset ring-emerald-500/25';

  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums ${colorClass}`}
    >
      {isUp ? (
        <ArrowUpRight className="h-3 w-3" />
      ) : isFlat ? (
        <Minus className="h-3 w-3" />
      ) : (
        <ArrowDownRight className="h-3 w-3" />
      )}
      {deltaPct > 0 ? `+${deltaPct.toFixed(1)}%` : `${deltaPct.toFixed(1)}%`} vs{' '}
      {windowDays}d
    </span>
  );
}

function formatNumber(n: number): string {
  return new Intl.NumberFormat('en-US').format(n);
}

function formatCurrency(n: number | null): string {
  if (n === null) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

export function KpiRow({ kpis, windowDays }: KpiRowProps) {
  const errorRateDisplay =
    kpis.errorRatePct.value !== null
      ? `${kpis.errorRatePct.value.toFixed(2)}%`
      : '—';
  const p95Display =
    kpis.weightedP95Ms.value !== null
      ? `${Math.round(kpis.weightedP95Ms.value)} ms`
      : '—';
  const spendDisplay = formatCurrency(kpis.totalSpendUsd.value);
  const efficiencyDisplay =
    kpis.costPerMillionReqs.value !== null
      ? `${formatCurrency(kpis.costPerMillionReqs.value)} / 1M reqs`
      : '—';

  return (
    <section
      aria-label="Key performance indicators"
      className="grid grid-cols-1 gap-3.5 md:grid-cols-3"
    >
      <div className="rounded-xl border border-white/[0.08] bg-[#0f1623] px-5 py-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Fleet Error Rate
          </span>
          <DeltaIndicator
            deltaPct={kpis.errorRatePct.deltaPct}
            windowDays={windowDays}
          />
        </div>
        <div className="mt-2.5 text-3xl font-semibold tracking-tight tabular-nums text-slate-50">
          {errorRateDisplay}
        </div>
        <div className="mt-1.5 text-xs text-slate-400 tabular-nums">
          {formatNumber(kpis.totalErrors)} errors /{' '}
          {formatNumber(kpis.totalRequests)} requests
        </div>
      </div>

      <div className="rounded-xl border border-white/[0.08] bg-[#0f1623] px-5 py-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Weighted P95 Latency
          </span>
          <DeltaIndicator
            deltaPct={kpis.weightedP95Ms.deltaPct}
            windowDays={windowDays}
          />
        </div>
        <div className="mt-2.5 text-3xl font-semibold tracking-tight tabular-nums text-slate-50">
          {p95Display}
        </div>
        <div className="mt-1.5 text-xs text-slate-400">
          Request-weighted across valid telemetry
        </div>
      </div>

      <div className="rounded-xl border border-white/[0.08] bg-[#0f1623] px-5 py-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Total Spend
          </span>
          <DeltaIndicator
            deltaPct={kpis.totalSpendUsd.deltaPct}
            windowDays={windowDays}
          />
        </div>
        <div className="mt-2.5 text-3xl font-semibold tracking-tight tabular-nums text-slate-50">
          {spendDisplay}
        </div>
        <div className="mt-1.5 flex items-center justify-between text-xs text-slate-400 tabular-nums">
          <span>Efficiency: {efficiencyDisplay}</span>
          {kpis.costPerMillionReqs.deltaPct !== null && (
            <span
              className={`font-mono text-[11px] font-medium ${
                kpis.costPerMillionReqs.deltaPct > 0
                  ? 'text-rose-400'
                  : 'text-emerald-400'
              }`}
            >
              {kpis.costPerMillionReqs.deltaPct > 0 ? '+' : ''}
              {kpis.costPerMillionReqs.deltaPct.toFixed(1)}% / 1M
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
