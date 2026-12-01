import { AlertTriangle, Crosshair, X } from 'lucide-react';
import type { DegradationAlert } from '../types';

interface AlertBannerProps {
  alerts: DegradationAlert[];
  focusedService: string;
  onFocusService: (service: string) => void;
}

export function AlertBanner({
  alerts,
  focusedService,
  onFocusService,
}: AlertBannerProps) {
  if (alerts.length === 0) {
    return null;
  }

  const primary = alerts[0];
  const secondary = alerts.slice(1);
  const isAlreadyFocused = focusedService === primary.service;

  return (
    <section
      aria-label="Automated degradation alerts"
      className="rounded-xl border border-rose-500/25 border-l-2 border-l-rose-500 bg-rose-500/[0.07] px-4 py-3"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-rose-500/15 text-rose-400">
            <AlertTriangle className="h-3.5 w-3.5" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-100">
              <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-rose-300">
                Degradation
              </span>
              <span className="font-medium">{primary.summary}</span>
            </div>
            {secondary.length > 0 && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-rose-200/80">
                {secondary.map((alert) => (
                  <span key={`${alert.service}-${alert.metric}`}>
                    {alert.summary}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="shrink-0">
          {isAlreadyFocused ? (
            <button
              type="button"
              onClick={() => onFocusService('')}
              className="inline-flex h-8 w-36 items-center justify-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/15 px-3 text-xs font-medium text-rose-100 transition hover:bg-rose-500/25"
            >
              <X className="h-3.5 w-3.5" />
              Clear Focus
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onFocusService(primary.service)}
              className="inline-flex h-8 w-36 items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white shadow-sm transition hover:bg-rose-500"
            >
              <Crosshair className="h-3.5 w-3.5" />
              Focus Service
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
