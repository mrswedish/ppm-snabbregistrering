// Visuell statistik-dashboard med nyckeltal och horisontella stapeldiagram.
import type { BarItem, DashboardData, MetricTone } from '../domain/dashboard';
import { formatPercent } from '../domain/report';

const TONE_STYLES: Record<MetricTone, { border: string; value: string; bar: string }> = {
  positive: { border: 'border-teal-700/40 bg-teal-50/50', value: 'text-teal-950', bar: 'bg-teal-700' },
  warning: { border: 'border-amber-700/40 bg-amber-50/60', value: 'text-amber-950', bar: 'bg-amber-700' },
  neutral: { border: 'border-slate-300 bg-slate-50', value: 'text-slate-950', bar: 'bg-slate-700' },
};

export function DashboardView({ data }: { data: DashboardData }) {
  return (
    <div className="space-y-6">
      {/* KPI-kort */}
      <section aria-label="Nyckeltal" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {data.kpis.map(kpi => {
          const style = TONE_STYLES[kpi.tone];
          return (
            <div key={kpi.id} className={`rounded-xl border p-4 ${style.border}`}>
              <p className="text-xs font-semibold tracking-wide text-slate-700 uppercase">{kpi.label}</p>
              <p className={`mt-2 text-3xl font-bold tabular-nums ${style.value}`}>
                {kpi.procent === null ? '–' : `${formatPercent(kpi.procent)} %`}
              </p>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
                <div
                  className={`h-full rounded-full ${style.bar}`}
                  style={{ width: `${Math.min(100, Math.max(0, kpi.procent ?? 0))}%` }}
                />
              </div>
              <p className="mt-2 text-xs text-slate-700 tabular-nums">
                {kpi.bas === 0 ? 'Inga besvarade ännu' : `${kpi.antal} av ${kpi.bas} besvarade`}
              </p>
            </div>
          );
        })}
      </section>

      {/* Stapeldiagram: jämförelse + topplista */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <BarChartCard
          title={data.comparisonTitle}
          items={data.comparisonBars}
          barClass="bg-teal-700"
          emptyText="Inga besvarade patienter att jämföra."
        />
        <BarChartCard
          title={data.topTitle}
          items={data.topItems}
          barClass="bg-slate-700"
          emptyText="Inga registrerade åtgärder eller anmärkningar."
        />
      </div>
    </div>
  );
}

function BarChartCard({
  title, items, barClass, emptyText,
}: {
  title: string;
  items: BarItem[];
  barClass: string;
  emptyText: string;
}) {
  return (
    <section className="report-card rounded-xl border border-slate-300 bg-white p-4 sm:p-5">
      <h2 className="text-base font-semibold text-slate-950">{title}</h2>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-slate-700">{emptyText}</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {items.map(item => {
            const width = Math.min(100, Math.max(0, item.procent ?? 0));
            return (
              <li key={item.label} className="space-y-1">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 font-medium text-slate-900">{item.label}</span>
                  <span className="shrink-0 font-semibold text-slate-900 tabular-nums">
                    {item.procent === null ? '–' : `${formatPercent(item.procent)} %`}
                    <span className="ml-1.5 text-xs font-normal text-slate-700">
                      ({item.antal}/{item.bas})
                    </span>
                  </span>
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
                  <div className={`h-full rounded-full ${barClass}`} style={{ width: `${width}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
