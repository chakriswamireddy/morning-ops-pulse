import { Fragment, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronRight } from 'lucide-react';
import type { ServiceBreakdownRow } from '../types';

interface ServiceTableProps {
  services: ServiceBreakdownRow[];
  activeService: string;
  onSelectService: (service: string) => void;
}

const FLAG_DESCRIPTIONS: Record<string, string> = {
  missing_metric: 'Null or malformed metric coerced to NULL',
  negative_value: 'Negative metric coerced to NULL',
  duplicate_resolved: 'Duplicate tuple deduplicated at ingestion',
  identifier_normalized: 'Casing or whitespace normalized',
  missing_region: 'Missing region coerced to unknown',
  errors_exceed_requests: 'Errors exceeded requests in telemetry',
};

function formatNumber(n: number): string {
  return new Intl.NumberFormat('en-US').format(n);
}

export function ServiceTable({
  services,
  activeService,
  onSelectService,
}: ServiceTableProps) {
  const [expandedService, setExpandedService] = useState<string | null>(null);

  return (
    <section
      aria-label="Service health breakdown"
      className="rounded-xl border border-white/[0.08] bg-[#0f1623]"
    >
      <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            Service &amp; Region Breakdown
          </h2>
          <p className="text-xs text-slate-400">
            Sorted by Error Rate descending (worst health first)
          </p>
        </div>
        {activeService && (
          <button
            type="button"
            onClick={() => onSelectService('')}
            className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08]"
          >
            Show all services
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] table-fixed divide-y divide-white/[0.06] text-left text-xs">
          <thead className="bg-[#0b101b] text-[11px] font-medium uppercase tracking-wider text-slate-400">
            <tr>
              <th className="w-[18%] px-5 py-2.5">Service</th>
              <th className="w-[16%] px-4 py-2.5">Region</th>
              <th className="w-[13%] px-4 py-2.5 text-right">Requests</th>
              <th className="w-[12%] px-4 py-2.5 text-right">Error Rate</th>
              <th className="w-[13%] px-4 py-2.5 text-right">Weighted P95</th>
              <th className="w-[14%] px-4 py-2.5 text-right">Spend</th>
              <th className="w-[14%] px-5 py-2.5">Data Quality</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {services.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-5 py-10 text-center text-xs text-slate-500"
                >
                  No services match the active filters.
                </td>
              </tr>
            ) : (
              services.map((svc) => {
                const isExpanded = expandedService === svc.serviceName;
                const isSelected = activeService === svc.serviceName;
                const highError = (svc.errorRatePct ?? 0) >= 1.0;

                return (
                  <Fragment key={svc.serviceName}>
                    <tr
                      className={`transition hover:bg-white/[0.03] ${
                        isSelected ? 'bg-sky-500/[0.06]' : ''
                      }`}
                    >
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            aria-label={`Toggle regions for ${svc.serviceName}`}
                            aria-expanded={isExpanded}
                            onClick={() =>
                              setExpandedService(
                                isExpanded ? null : svc.serviceName,
                              )
                            }
                            className="rounded p-0.5 text-slate-500 transition hover:bg-white/[0.06] hover:text-slate-200"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                              highError ? 'bg-rose-400' : 'bg-emerald-400'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              onSelectService(
                                isSelected ? '' : svc.serviceName,
                              )
                            }
                            className="truncate font-mono text-xs font-medium text-slate-100 hover:text-sky-300"
                          >
                            {svc.serviceName}
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {svc.regions.map((region) => (
                            <span
                              key={region}
                              className="rounded border border-white/[0.06] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[11px] text-slate-300"
                            >
                              {region}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-300">
                        {formatNumber(svc.requests)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <span
                          className={`inline-flex rounded-md px-2 py-0.5 font-medium ${
                            highError
                              ? 'bg-rose-500/15 text-rose-300 ring-1 ring-inset ring-rose-500/25'
                              : 'text-slate-200'
                          }`}
                        >
                          {svc.errorRatePct !== null
                            ? `${svc.errorRatePct.toFixed(2)}%`
                            : '—'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-200">
                        {svc.weightedP95Ms !== null
                          ? `${Math.round(svc.weightedP95Ms)} ms`
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <div className="font-medium text-slate-100">
                          ${svc.totalSpendUsd.toFixed(2)}
                        </div>
                        {svc.costPerMillionReqs !== null && (
                          <div className="text-[10px] text-slate-500">
                            ${svc.costPerMillionReqs.toFixed(2)} / 1M
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        {svc.dataQualityFlags.length > 0 ? (
                          <span
                            title={svc.dataQualityFlags
                              .map((f) => FLAG_DESCRIPTIONS[f] ?? f)
                              .join(' • ')}
                            className="inline-flex cursor-help items-center gap-1 rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300"
                          >
                            <AlertCircle className="h-3 w-3 shrink-0" />
                            <span>{svc.flaggedRowCount} sanitized</span>
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-500">
                            Clean
                          </span>
                        )}
                      </td>
                    </tr>

                    {isExpanded &&
                      svc.regionBreakdown.map((reg) => (
                        <tr
                          key={`${svc.serviceName}-${reg.region}`}
                          className="bg-[#090d16]/70 text-[11px] text-slate-400"
                        >
                          <td className="py-2 pl-12 pr-4 font-mono text-slate-300">
                            ↳ {reg.region}
                          </td>
                          <td className="px-4 py-2">{reg.rowCount} days</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">
                            {formatNumber(reg.requests)}
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">
                            {reg.errorRatePct !== null
                              ? `${reg.errorRatePct.toFixed(2)}%`
                              : '—'}
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">
                            {reg.weightedP95Ms !== null
                              ? `${Math.round(reg.weightedP95Ms)} ms`
                              : '—'}
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">
                            ${reg.totalSpendUsd.toFixed(2)}
                          </td>
                          <td className="px-5 py-2 font-mono text-[10px]">
                            {reg.dataQualityFlags.length > 0
                              ? reg.dataQualityFlags.join(', ')
                              : 'Clean'}
                          </td>
                        </tr>
                      ))}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
