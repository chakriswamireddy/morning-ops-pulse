import { useState } from 'react';
import {
  ChevronDown,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { DashboardFilters, IngestionAuditInfo } from '../types';

interface FilterBarProps {
  filters: DashboardFilters;
  availableServices: string[];
  datasetMinDate: string | null;
  datasetMaxDate: string | null;
  windowDays: number;
  hasAlerts: boolean;
  audit: IngestionAuditInfo | null;
  onChange: (next: DashboardFilters) => void;
  onPresetDays: (days: number | 'all') => void;
  onReset: () => void;
}

const FLAG_LABELS: Record<string, string> = {
  missing_metric: 'Missing/null metric coerced to NULL',
  negative_value: 'Negative metric coerced to NULL',
  duplicate_resolved: 'Duplicate (date, service, region) deduplicated',
  identifier_normalized: 'Casing/whitespace normalized',
  missing_region: 'Missing region coerced to unknown',
  errors_exceed_requests: 'Errors > requests flagged',
};

function computeActivePreset(
  startDate: string,
  endDate: string,
  datasetMinDate: string | null,
  datasetMaxDate: string | null,
): '7d' | '14d' | 'all' | 'custom' {
  if (!datasetMinDate || !datasetMaxDate) return 'custom';
  if (startDate === datasetMinDate && endDate === datasetMaxDate) return 'all';
  if (endDate !== datasetMaxDate) return 'custom';

  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return 'custom';
  const days = Math.round((endMs - startMs) / 86_400_000) + 1;
  if (days === 7) return '7d';
  if (days === 14) return '14d';
  return 'custom';
}

export function FilterBar({
  filters,
  availableServices,
  datasetMinDate,
  datasetMaxDate,
  windowDays,
  hasAlerts,
  audit,
  onChange,
  onPresetDays,
  onReset,
}: FilterBarProps) {
  const [auditOpen, setAuditOpen] = useState(false);

  const activePreset = computeActivePreset(
    filters.startDate,
    filters.endDate,
    datasetMinDate,
    datasetMaxDate,
  );

  const hasCustomFilters =
    Boolean(filters.service) ||
    Boolean(filters.search) ||
    (Boolean(datasetMinDate) &&
      Boolean(datasetMaxDate) &&
      (filters.startDate !== datasetMinDate || filters.endDate !== datasetMaxDate));

  return (
    <header className="space-y-4">
      {/* Masthead */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
              hasAlerts
                ? 'bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.65)]'
                : 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.5)]'
            }`}
          />
          <div>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="text-xl font-semibold tracking-tight text-slate-50">
                Morning Operations Pulse
              </h1>
              {datasetMinDate && datasetMaxDate && (
                <span className="font-mono text-xs text-slate-400">
                  {datasetMinDate} → {datasetMaxDate} · {windowDays}d view ·{' '}
                  {availableServices.length} services
                </span>
              )}
            </div>
          </div>
        </div>

        {audit && (
          <div className="relative self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setAuditOpen((prev) => !prev)}
              aria-expanded={auditOpen}
              className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#0f1623] px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-amber-500/40 hover:text-slate-100"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
              <span className="tabular-nums">
                {audit.loadedRowCount}/{audit.rawRowCount} rows ·{' '}
                <span className="text-amber-300">
                  {audit.flaggedRowCount} sanitized
                </span>
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-slate-500 transition-transform ${
                  auditOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {auditOpen && (
              <div
                role="dialog"
                aria-label="Data quality audit details"
                className="absolute right-0 top-full z-40 mt-2 w-80 rounded-xl border border-white/[0.1] bg-[#131b2b] p-4 text-xs text-slate-200 shadow-2xl sm:w-96"
              >
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <h2 className="font-semibold text-slate-50">
                      Data Ingestion Audit
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Transparent sanitization ledger
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAuditOpen(false)}
                    aria-label="Close audit details"
                    className="rounded-md p-1 text-slate-400 hover:bg-white/[0.06] hover:text-slate-200"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-2 rounded-lg border border-white/[0.06] bg-[#090d16] p-2.5 text-center">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-slate-500">
                      Raw
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-100">
                      {audit.rawRowCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-slate-500">
                      Loaded
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-emerald-400">
                      {audit.loadedRowCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-slate-500">
                      Flagged
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-amber-400">
                      {audit.flaggedRowCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-slate-500">
                      Dropped
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-300">
                      {audit.droppedRowCount}
                    </div>
                  </div>
                </div>

                {audit.notes.flagCounts && (
                  <div className="mt-3 space-y-1.5">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                      Flag Breakdown
                    </div>
                    {Object.entries(audit.notes.flagCounts).map(([flag, count]) => (
                      <div
                        key={flag}
                        className="flex items-center justify-between gap-2 text-slate-300"
                      >
                        <span className="truncate">
                          {FLAG_LABELS[flag] ?? flag}
                        </span>
                        <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-slate-100">
                          {count}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {audit.notes.anomalyDetails &&
                  audit.notes.anomalyDetails.length > 0 && (
                    <div className="mt-3 border-t border-white/[0.08] pt-2.5">
                      <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                        Sanitized Records
                      </div>
                      <ul className="max-h-36 space-y-1.5 overflow-y-auto pr-1 text-[11px]">
                        {audit.notes.anomalyDetails.map((item) => (
                          <li
                            key={`${item.recordedDate}-${item.serviceName}-${item.region}`}
                            className="flex items-center justify-between gap-2 rounded bg-white/[0.03] px-2 py-1"
                          >
                            <span className="truncate font-mono text-slate-200">
                              {item.recordedDate} · {item.serviceName}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-amber-300">
                              {item.flags.join(', ')}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Fixed-geometry Command Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#0f1623] p-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="group"
            aria-label="Date range presets"
            className="inline-flex shrink-0 rounded-lg border border-white/[0.06] bg-[#090d16] p-0.5"
          >
            {(
              [
                { key: '7d', label: 'Last 7D', arg: 7 },
                { key: '14d', label: 'Last 14D', arg: 14 },
                { key: 'all', label: 'All 30D', arg: 'all' },
              ] as const
            ).map((preset) => (
              <button
                key={preset.key}
                type="button"
                onClick={() => onPresetDays(preset.arg)}
                className={`w-[72px] rounded-md py-1.5 text-center text-xs font-medium transition ${
                  activePreset === preset.key
                    ? 'bg-slate-800 text-slate-50 shadow-sm ring-1 ring-white/[0.08]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <input
              type="date"
              aria-label="Start date"
              value={filters.startDate}
              min={datasetMinDate ?? undefined}
              max={filters.endDate || datasetMaxDate || undefined}
              onChange={(e) =>
                onChange({ ...filters, startDate: e.target.value })
              }
              className="h-8 w-[134px] rounded-lg border border-white/[0.08] bg-[#090d16] px-2.5 font-mono text-xs text-slate-200 transition focus:border-sky-500/60 focus:outline-none"
            />
            <span className="text-xs text-slate-500">–</span>
            <input
              type="date"
              aria-label="End date"
              value={filters.endDate}
              min={filters.startDate || datasetMinDate || undefined}
              max={datasetMaxDate ?? undefined}
              onChange={(e) => onChange({ ...filters, endDate: e.target.value })}
              className="h-8 w-[134px] rounded-lg border border-white/[0.08] bg-[#090d16] px-2.5 font-mono text-xs text-slate-200 transition focus:border-sky-500/60 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Fixed-width select wrapper prevents dropdown option length from shifting layout */}
          <div className="relative w-44 shrink-0">
            <select
              aria-label="Filter by service"
              value={filters.service}
              onChange={(e) => onChange({ ...filters, service: e.target.value })}
              className="h-8 w-full appearance-none truncate rounded-lg border border-white/[0.08] bg-[#090d16] pl-3 pr-8 text-xs font-medium text-slate-200 transition focus:border-sky-500/60 focus:outline-none"
            >
              <option value="">All Services</option>
              {availableServices.map((svc) => (
                <option key={svc} value={svc}>
                  {svc}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          </div>

          <div className="relative w-52 shrink-0">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              aria-label="Search service or region"
              placeholder="Filter service or region…"
              value={filters.search}
              onChange={(e) => onChange({ ...filters, search: e.target.value })}
              className="h-8 w-full rounded-lg border border-white/[0.08] bg-[#090d16] pl-8 pr-3 text-xs text-slate-200 placeholder:text-slate-500 transition focus:border-sky-500/60 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={onReset}
            disabled={!hasCustomFilters}
            className={`inline-flex h-8 w-[76px] shrink-0 items-center justify-center gap-1 rounded-lg border text-xs font-medium transition ${
              hasCustomFilters
                ? 'border-white/[0.1] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
                : 'cursor-default border-transparent text-slate-600 opacity-50'
            }`}
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
        </div>
      </div>
    </header>
  );
}
