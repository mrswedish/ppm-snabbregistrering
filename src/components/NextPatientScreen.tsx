// Tydlig mellansida efter att en patient har sparats, innan nästa patient startas.
// Förhindrar att man missar skiftet mellan två patienter utan att sakta ner tangentbordsflödet.
import { useEffect, useRef } from 'react';
import { ArrowRight, CheckCircle2, Home, RotateCcw } from 'lucide-react';
import { acceptsInput } from '../domain/input';
import type { Settings } from '../domain/types';
import { MONTHS_SV, currentMonth, formatPeriod, moduleLabels } from './format';
import { PAGE_HEADING, PRIMARY_BUTTON, SECONDARY_BUTTON } from './styles';

interface NextPatientScreenProps {
  savedNumber: number;
  nextNumber: number;
  settings: Settings;
  savedInPeriod: number;
  draftsCount: number;
  onChangeMonth(month: string): void;
  onStartNext(): void;
  onReopenSaved(): void;
  onHome(): void;
}

const now = () => performance.now();
const isControl = (el: EventTarget | null) =>
  el instanceof HTMLElement && el.closest('button, a[href], summary, input, textarea, select') !== null;

export function NextPatientScreen({
  savedNumber, nextNumber, settings, savedInPeriod, draftsCount,
  onChangeMonth, onStartNext, onReopenSaved, onHome,
}: NextPatientScreenProps) {
  const shownAt = useRef(now());
  const headingRef = useRef<HTMLHeadingElement>(null);
  const latestStart = useRef(onStartNext);
  latestStart.current = onStartNext;

  const activeMonth = /^\d{4}-\d{2}/.test(settings.datum) ? settings.datum.slice(0, 7) : currentMonth();
  const activeYear = Number(activeMonth.slice(0, 4));
  const nowYear = new Date().getFullYear();
  const years = [...new Set([nowYear - 1, nowYear, nowYear + 1, activeYear])].sort((a, b) => a - b);

  useEffect(() => {
    headingRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]')) return;
      if (e.key !== 'Enter' || e.repeat || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (isControl(e.target)) return;
      e.preventDefault();
      if (acceptsInput(shownAt.current, now())) latestStart.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const guard = (action: () => void) => {
    if (acceptsInput(shownAt.current, now())) action();
  };

  return (
    <section className="mx-auto max-w-2xl space-y-6">
      <div
        role="status"
        className="flex items-start gap-3 rounded-xl border-2 border-teal-800 bg-teal-50 p-5 text-teal-950"
      >
        <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-teal-800" aria-hidden="true" />
        <div className="space-y-1">
          <h1 ref={headingRef} tabIndex={-1} className={`${PAGE_HEADING} text-teal-950 focus:outline-none`}>
            Patient {savedNumber} är sparad
          </h1>
          <p className="text-sm font-medium text-teal-900">
            {savedInPeriod} {savedInPeriod === 1 ? 'sparad patient' : 'sparade patienter'} på {settings.enhet} ({formatPeriod(settings.datum)})
            {draftsCount > 0 && ` · ${draftsCount} påbörjade`}
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-300 bg-white p-6 space-y-5">
        <div className="space-y-1">
          <p className="text-xs font-semibold tracking-wide text-slate-600 uppercase">Nästa registrering</p>
          <h2 className="text-xl font-bold text-slate-950">Redo för Patient {nextNumber}?</h2>
          <p className="text-sm text-slate-800">
            {settings.sjukhus} · {settings.enhet} · <span className="capitalize tabular-nums">{formatPeriod(settings.datum)}</span>
            {' '}· {moduleLabels(settings.moduler)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
          <span className="font-semibold text-slate-900">Mätmånad för nästa patient:</span>
          <select
            aria-label="Mätmånad"
            value={activeMonth.slice(5, 7)}
            onChange={e => onChangeMonth(`${activeMonth.slice(0, 4)}-${e.target.value}`)}
            className="min-h-[38px] rounded-md border border-slate-400 bg-white px-2.5 py-1 text-sm text-slate-950 capitalize"
          >
            {MONTHS_SV.map((label, i) => {
              const code = String(i + 1).padStart(2, '0');
              return <option key={code} value={code}>{label}</option>;
            })}
          </select>
          <select
            aria-label="Mätår"
            value={activeMonth.slice(0, 4)}
            onChange={e => onChangeMonth(`${e.target.value}-${activeMonth.slice(5, 7)}`)}
            className="min-h-[38px] rounded-md border border-slate-400 bg-white px-2.5 py-1 text-sm text-slate-950 tabular-nums"
          >
            {years.map(y => <option key={y} value={String(y)}>{y}</option>)}
          </select>
        </div>

        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => guard(onStartNext)} className={PRIMARY_BUTTON}>
            Starta Patient {nextNumber}
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => guard(onReopenSaved)} className={SECONDARY_BUTTON}>
            <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
            Öppna Patient {savedNumber} igen
          </button>
          <button type="button" onClick={() => guard(onHome)} className={SECONDARY_BUTTON}>
            <Home className="h-4 w-4 shrink-0" aria-hidden="true" />
            Till startsidan
          </button>
        </div>

        <p className="text-sm text-slate-700">
          Tryck Enter för att starta Patient {nextNumber}. Ingen ny patient skapas förrän du startar.
        </p>
      </div>
    </section>
  );
}
