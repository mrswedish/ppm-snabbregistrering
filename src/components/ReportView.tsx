import { useId, useState } from 'react';
import { Printer } from 'lucide-react';
import { getCatalog } from '../domain/catalog';
import { buildDashboard } from '../domain/dashboard';
import {
  buildReport, comments, demoCount, formatPercent, measurementDates, patientsPerHospital,
  type ReportTable,
} from '../domain/report';
import type { ModuleId, Patient } from '../domain/types';
import { DashboardView } from './DashboardView';
import { DemoWarning } from './DemoWarning';
import { formatPeriod, formatPeriodRange } from './format';
import { PAGE_HEADING, PRIMARY_BUTTON } from './styles';

type GroupBy = Parameters<typeof buildReport>[1];
type ViewMode = 'both' | 'dashboard' | 'tables';

const GROUPINGS: { id: GroupBy; label: string }[] = [
  { id: 'enhet', label: 'Enhet' },
  { id: 'sjukhus', label: 'Sjukhus' },
];

const VIEW_MODES: { id: ViewMode; label: string }[] = [
  { id: 'both', label: 'Dashboard + tabeller' },
  { id: 'dashboard', label: 'Endast dashboard' },
  { id: 'tables', label: 'Endast tabeller' },
];

/** Så många kolumngrupper får plats på ett liggande A4. Fler delas upp i flera tabeller. */
const PRINT_GROUPS = 6;

const CHOICE = 'flex min-h-[38px] cursor-pointer items-center gap-2 rounded-lg border border-slate-400 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-100 has-checked:border-teal-800 has-checked:bg-teal-50 sm:text-sm';
const CARD = 'report-card rounded-xl border border-slate-300 bg-white p-4 sm:p-5';
const CELL = 'border border-slate-300 px-3 py-2';
const NUMBER = `${CELL} text-right tabular-nums whitespace-nowrap`;
const TOTAL = 'bg-slate-100 font-semibold';

export function ReportView({ patienter }: { patienter: Patient[] }) {
  const catalog = getCatalog();
  const visibleModules = catalog.modules.filter(
    m => !m.archived || patienter.some(p => p.status === 'sparad' && p.moduler.includes(m.id)),
  );
  // Förvalt är det första området som har sparade patienter.
  const [module, setModule] = useState<ModuleId>(
    () => visibleModules.find(m => measurementDates(patienter, m.id) !== null)?.id ?? visibleModules[0]?.id ?? 'fall',
  );
  const [groupBy, setGroupBy] = useState<GroupBy>('enhet');
  const [viewMode, setViewMode] = useState<ViewMode>('both');
  const [selectedMonth, setSelectedMonth] = useState<string>('all');

  const activeModule = visibleModules.some(m => m.id === module) ? module : (visibleModules[0]?.id ?? 'fall');
  const availableMonths = [...new Set(
    patienter
      .filter(p => p.status === 'sparad' && p.moduler.includes(activeModule))
      .map(p => p.datum.slice(0, 7)),
  )].sort().reverse();

  const effectiveMonth = selectedMonth !== 'all' && availableMonths.includes(selectedMonth) ? selectedMonth : 'all';
  const filteredPatients = effectiveMonth === 'all'
    ? patienter
    : patienter.filter(p => p.datum.slice(0, 7) === effectiveMonth);

  const label = catalog.modules.find(m => m.id === activeModule)?.label ?? activeModule;
  const dates = effectiveMonth === 'all'
    ? measurementDates(filteredPatients, activeModule)
    : effectiveMonth;
  const hospitals = patientsPerHospital(filteredPatients, activeModule);
  const total = hospitals.reduce((sum, h) => sum + h.antal, 0);
  const dashboard = total === 0 ? null : buildDashboard(filteredPatients, groupBy, activeModule);
  const tables = total === 0 ? [] : buildReport(filteredPatients, groupBy, activeModule);
  const units = comments(filteredPatients, activeModule);
  const demo = demoCount(filteredPatients, activeModule);
  const drafts = filteredPatients.filter(p => p.status === 'utkast' && p.moduler.includes(activeModule)).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 tabIndex={-1} className={PAGE_HEADING}>
          Sammanställning: {label}{dates && <>, <span className="capitalize tabular-nums">{formatPeriodRange(dates)}</span></>}
        </h1>
        <p className="mt-1 text-sm text-slate-800">
          {total} sparade patienter. Bara sparade patienter räknas.
          {drafts > 0 && ` Påbörjade som inte är med: ${drafts}.`}
        </p>
      </div>

      {/* Ska synas även i utskriften. */}
      {demo > 0 && (
        <DemoWarning>
          Övningsdata ingår. Påhittade övningspatienter i sammanställningen: {demo} av {total}.
          Siffrorna och kommentarerna får inte användas som mätresultat. Övningsdatan tas bort under
          Data.
        </DemoWarning>
      )}

      <div className="no-print flex flex-wrap items-end gap-x-5 gap-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <Choices<ModuleId> legend="Område" name="report-module" options={visibleModules} value={activeModule} onChange={setModule} />
        <Choices<GroupBy> legend="Gruppera efter" name="report-group" options={GROUPINGS} value={groupBy} onChange={setGroupBy} />
        {availableMonths.length > 0 && (
          <div>
            <label htmlFor="report-month" className="block text-xs font-semibold text-slate-800">Mätmånad</label>
            <select
              id="report-month"
              value={effectiveMonth}
              onChange={e => setSelectedMonth(e.target.value)}
              className="mt-1.5 min-h-[38px] rounded-lg border border-slate-400 bg-white px-3 py-1.5 text-xs font-medium text-slate-950 sm:text-sm"
            >
              <option value="all">Alla månader</option>
              {availableMonths.map(m => {
                const text = formatPeriod(m);
                return <option key={m} value={m}>{text.charAt(0).toUpperCase() + text.slice(1)}</option>;
              })}
            </select>
          </div>
        )}
        <Choices<ViewMode> legend="Visa" name="report-view" options={VIEW_MODES} value={viewMode} onChange={setViewMode} />
        <button type="button" onClick={() => window.print()} className={`${PRIMARY_BUTTON} xl:ml-auto`}>
          <Printer className="h-4 w-4 shrink-0" aria-hidden="true" />
          Skriv ut
        </button>
      </div>

      {total === 0 ? (
        <p className={`${CARD} text-sm text-slate-800`}>
          Det finns inga sparade patienter med området {label}.
        </p>
      ) : (
        <>
          {dashboard && viewMode !== 'tables' && <DashboardView data={dashboard} />}
          {viewMode !== 'dashboard' && (
            <>
              <section className={CARD}>
                <HospitalTable hospitals={hospitals} total={total} />
              </section>
              {tables.map(table => <QuestionCard key={table.key} table={table} />)}
              <section aria-labelledby="comments-heading" className="rounded-xl border border-slate-300 bg-white p-4 sm:p-5 print:border-0 print:p-0">
                <h2 id="comments-heading" className="text-lg font-semibold text-slate-950">Kommentarer per enhet</h2>
                {units.length === 0 && <p className="mt-2 text-sm text-slate-800">Inga kommentarer.</p>}
                {units.map(unit => (
                  <div key={unit.enhet} className="mt-4">
                    <h3 className="break-after-avoid text-base font-semibold text-slate-950">{unit.enhet}</h3>
                    <ul className="mt-2 divide-y divide-slate-200 text-sm text-slate-900">
                      {unit.poster.map(post => (
                        <li key={`${post.nummer} ${post.fraga}`} className="break-inside-avoid py-2">
                          <p className="text-slate-700">Patient {post.nummer} · {post.fraga}</p>
                          <p className="mt-0.5 whitespace-pre-wrap wrap-anywhere">{post.text}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}

interface ChoicesProps<T extends string> {
  legend: string;
  name: string;
  options: { id: T; label: string }[];
  value: T;
  onChange(value: T): void;
}

function Choices<T extends string>({ legend, name, options, value, onChange }: ChoicesProps<T>) {
  return (
    <fieldset>
      <legend className="text-xs font-semibold text-slate-800">{legend}</legend>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {options.map(option => (
          <label key={option.id} className={CHOICE}>
            <input
              type="radio"
              name={name}
              checked={value === option.id}
              onChange={() => onChange(option.id)}
              className="h-4 w-4 shrink-0 accent-teal-800"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Rullar i sidled på skärm. Fokuserbar så att det går även med tangentbordet. */
function Scroll({ labelledBy, children }: { labelledBy: string; children: React.ReactNode }) {
  return (
    <div role="region" aria-labelledby={labelledBy} tabIndex={0} className="overflow-x-auto print:overflow-visible">
      {children}
    </div>
  );
}

function HospitalTable({ hospitals, total }: {
  hospitals: ReturnType<typeof patientsPerHospital>; total: number;
}) {
  const id = useId();
  return (
    <Scroll labelledBy={id}>
      <table className="report-table w-full max-w-2xl border-collapse text-sm text-slate-900">
        <caption id={id} className="mb-2 text-left text-base font-semibold text-slate-950">
          Antal patienter per sjukhus
        </caption>
        <thead>
          <tr className="bg-slate-100">
            <th scope="col" className={`${CELL} text-left`}>Sjukhus</th>
            <th scope="col" className={`${CELL} text-right`}>Antal</th>
            <th scope="col" className={`${CELL} text-right`}>%</th>
          </tr>
        </thead>
        <tbody>
          {hospitals.map(h => (
            <tr key={h.sjukhus}>
              <th scope="row" className={`${CELL} text-left font-medium`}>{h.sjukhus}</th>
              <td className={NUMBER}>{h.antal}</td>
              <td className={NUMBER}>{formatPercent(h.procent)}</td>
            </tr>
          ))}
          <tr className={TOTAL}>
            <th scope="row" className={`${CELL} text-left`}>Total</th>
            <td className={NUMBER}>{total}</td>
            <td className={NUMBER}>{formatPercent(100)}</td>
          </tr>
        </tbody>
      </table>
    </Scroll>
  );
}

function QuestionCard({ table }: { table: ReportTable }) {
  const all = table.kolumner.map((_, index) => index);
  const parts: number[][] = [];
  for (let i = 0; i < all.length; i += PRINT_GROUPS) parts.push(all.slice(i, i + PRINT_GROUPS));
  const split = parts.length > 1;
  const multi = getCatalog().questions[table.key.replace(/^PVK\d\./, '')]?.type === 'multi';

  return (
    // En delad tabell får brytas mellan delarna. Annars hålls frågan ihop på en sida.
    <section className={split ? CARD : `${CARD} break-inside-avoid`}>
      <div className={split ? 'print:hidden' : undefined}>
        <AnswerTable table={table} columns={all} title={table.titel} />
      </div>
      {split && (
        <div className="hidden space-y-4 print:block">
          {parts.map((columns, index) => (
            <div key={columns[0]} className="break-inside-avoid">
              <AnswerTable
                table={table}
                columns={columns}
                title={`${table.titel} (del ${index + 1} av ${parts.length})`}
              />
            </div>
          ))}
        </div>
      )}
      {multi && (
        <p className="mt-2 text-xs text-slate-700">
          Flera svar kan väljas. Procenten räknas på antalet patienter som har besvarat frågan, så
          summan kan bli över 100 %.
        </p>
      )}
    </section>
  );
}

function AnswerTable({ table, columns, title }: { table: ReportTable; columns: number[]; title: string }) {
  const id = useId();
  const counts = [
    { label: 'Besvarade', values: table.besvarade, total: table.besvaradeTotal },
    { label: 'Ej besvarade', values: table.ejBesvarade, total: table.ejBesvaradeTotal },
  ];
  return (
    <Scroll labelledBy={id}>
      <table className="report-table w-full border-collapse text-sm text-slate-900">
        <caption id={id} className="mb-2 text-left text-base font-semibold text-slate-950">{title}</caption>
        <thead>
          <tr className="bg-slate-100">
            <th scope="col" rowSpan={2} className={`${CELL} min-w-48 text-left align-bottom print:min-w-0`}>Svar</th>
            {columns.map(i => (
              <th key={i} scope="colgroup" colSpan={2} className={`${CELL} min-w-32 text-center align-bottom print:min-w-0`}>
                {table.kolumner[i]}
              </th>
            ))}
            <th scope="colgroup" colSpan={2} className={`${CELL} min-w-32 text-center align-bottom print:min-w-0`}>Total</th>
          </tr>
          <tr className="bg-slate-100">
            {[...columns, 'total'].flatMap(i => [
              <th key={`${i}-antal`} scope="col" className={`${CELL} text-right font-medium`}>Antal</th>,
              <th key={`${i}-procent`} scope="col" className={`${CELL} text-right font-medium`}>%</th>,
            ])}
          </tr>
        </thead>
        <tbody>
          {table.rader.map(row => (
            <tr key={row.label}>
              <th scope="row" className={`${CELL} text-left font-medium`}>{row.label}</th>
              {columns.flatMap(i => [
                <td key={`${i}-antal`} className={NUMBER}>{row.celler[i].antal}</td>,
                <td key={`${i}-procent`} className={NUMBER}>{formatPercent(row.celler[i].procent)}</td>,
              ])}
              <td className={`${NUMBER} ${TOTAL}`}>{row.total.antal}</td>
              <td className={`${NUMBER} ${TOTAL}`}>{formatPercent(row.total.procent)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          {counts.map(count => (
            <tr key={count.label}>
              <th scope="row" className={`${CELL} text-left font-medium`}>{count.label}</th>
              {columns.map(i => (
                <td key={i} colSpan={2} className={NUMBER}>{count.values[i]}</td>
              ))}
              <td colSpan={2} className={`${NUMBER} ${TOTAL}`}>{count.total}</td>
            </tr>
          ))}
        </tfoot>
      </table>
    </Scroll>
  );
}
