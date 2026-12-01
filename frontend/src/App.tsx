import { useCallback, useEffect, useState } from 'react';
import { AlertBanner } from './components/AlertBanner';
import { FilterBar } from './components/FilterBar';
import { KpiRow } from './components/KpiRow';
import { ServiceTable } from './components/ServiceTable';
import { TrendChart } from './components/TrendChart';
import type { DashboardFilters, DashboardResponse } from './types';

function shiftDateDays(dateStr: string, deltaDays: number): string {
  const ms = Date.parse(`${dateStr}T00:00:00Z`) + deltaDays * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

export default function App() {
  const [filters, setFilters] = useState<DashboardFilters>({
    service: '',
    startDate: '',
    endDate: '',
    search: '',
  });
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchDashboard = useCallback(async (activeFilters: DashboardFilters) => {
    const params = new URLSearchParams();
    if (activeFilters.service) params.set('service', activeFilters.service);
    if (activeFilters.startDate) params.set('startDate', activeFilters.startDate);
    if (activeFilters.endDate) params.set('endDate', activeFilters.endDate);
    if (activeFilters.search) params.set('search', activeFilters.search);

    const qs = params.toString();
    const url = qs ? `/api/dashboard?${qs}` : '/api/dashboard';

    setLoading(true);
    setError(null);
    try {
      const response = await fetch(url);
      if (!response.ok) {
        const errPayload = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(
          errPayload?.error ?? `Request failed (${response.status})`,
        );
      }
      const payload = (await response.json()) as DashboardResponse;
      setData(payload);

      if (
        !activeFilters.startDate &&
        !activeFilters.endDate &&
        payload.meta.appliedStartDate &&
        payload.meta.appliedEndDate
      ) {
        setFilters((prev) =>
          prev.startDate || prev.endDate
            ? prev
            : {
                ...prev,
                startDate: payload.meta.appliedStartDate ?? '',
                endDate: payload.meta.appliedEndDate ?? '',
              },
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchDashboard(filters);
    }, filters.search ? 150 : 0);

    return () => window.clearTimeout(timer);
  }, [filters, fetchDashboard]);

  const handlePresetDays = (days: number | 'all') => {
    if (!data?.meta.datasetMaxDate || !data?.meta.datasetMinDate) return;
    if (days === 'all') {
      setFilters((prev) => ({
        ...prev,
        startDate: data.meta.datasetMinDate!,
        endDate: data.meta.datasetMaxDate!,
      }));
      return;
    }
    const candidateStart = shiftDateDays(data.meta.datasetMaxDate, -(days - 1));
    const boundedStart =
      candidateStart < data.meta.datasetMinDate
        ? data.meta.datasetMinDate
        : candidateStart;
    setFilters((prev) => ({
      ...prev,
      startDate: boundedStart,
      endDate: data.meta.datasetMaxDate!,
    }));
  };

  const handleReset = () => {
    setFilters({
      service: '',
      startDate: data?.meta.datasetMinDate ?? '',
      endDate: data?.meta.datasetMaxDate ?? '',
      search: '',
    });
  };

  const handleFocusService = (service: string) => {
    setFilters((prev) => ({ ...prev, service }));
  };

  return (
    <div className="min-h-screen bg-[#090d16] px-4 py-6 text-slate-100 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-[1360px] space-y-4">
        <FilterBar
          filters={filters}
          availableServices={data?.meta.availableServices ?? []}
          datasetMinDate={data?.meta.datasetMinDate ?? null}
          datasetMaxDate={data?.meta.datasetMaxDate ?? null}
          windowDays={data?.meta.windowDays ?? 30}
          hasAlerts={(data?.alerts.length ?? 0) > 0}
          audit={data?.audit ?? null}
          onChange={setFilters}
          onPresetDays={handlePresetDays}
          onReset={handleReset}
        />

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-200"
          >
            {error}
          </div>
        )}

        {loading && !data ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-28 animate-pulse rounded-xl border border-white/[0.06] bg-[#0f1623]"
                />
              ))}
            </div>
            <div className="h-[348px] animate-pulse rounded-xl border border-white/[0.06] bg-[#0f1623]" />
            <div className="h-64 animate-pulse rounded-xl border border-white/[0.06] bg-[#0f1623]" />
          </div>
        ) : (
          data && (
            <div
              className={`space-y-4 transition-opacity duration-150 ${
                loading ? 'opacity-80' : 'opacity-100'
              }`}
            >
              <AlertBanner
                alerts={data.alerts}
                focusedService={filters.service}
                onFocusService={handleFocusService}
              />

              <KpiRow kpis={data.kpis} windowDays={data.meta.windowDays} />

              <TrendChart
                dailySeries={data.dailySeries}
                activeService={filters.service}
              />

              <ServiceTable
                services={data.services}
                activeService={filters.service}
                onSelectService={handleFocusService}
              />
            </div>
          )
        )}
      </div>
    </div>
  );
}
