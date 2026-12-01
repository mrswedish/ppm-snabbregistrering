// Tydlig mellansida efter att en patient har sparats, innan nästa patient startas.
// Förhindrar att man missar skiftet mellan två patienter utan att sakta ner tangentbordsflödet.
import { useEffect, useRef } from 'react';
import { ArrowRight, CheckCircle2, Home, RotateCcw } from 'lucide-react';
import { acceptsInput } from '../domain/input';
import type { Settings } from '../domain/types';
import { formatPeriod, moduleLabels } from './format';
import { PAGE_HEADING, PRIMARY_BUTTON, SECONDARY_BUTTON } from './styles';

interface NextPatientScreenProps {
  savedNumber: number;
  nextNumber: number;
  settings: Settings;
  savedInPeriod: number;
  draftsCount: number;
  onStartNext(): void;
  onReopenSaved(): void;
  onHome(): void;
}

const now = () => performance.now();
const isControl = (el: EventTarget | null) =>
  el instanceof HTMLElement && el.closest('button, a[href], summary, input, textarea, select') !== null;

export function NextPatientScreen({
  savedNumber, nextNumber, settings, savedInPeriod, draftsCount,
  onStartNext, onReopenSaved, onHome,
}: NextPatientScreenProps) {
  const shownAt = useRef(now());
  const headingRef = useRef<HTMLHeadingElement>(null);
  const latestStart = useRef(onStartNext);
  latestStart.current = onStartNext;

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

        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => guard(onStartNext)} className={PRIMARY_BUTTON}>
            Ny registrering (Patient {nextNumber})
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => guard(onReopenSaved)} className={SECONDARY_BUTTON}>
            <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
            Öppna Patient {savedNumber} igen
          </button>
          <button type="button" onClick={() => guard(onHome)} className={SECONDARY_BUTTON}>
            <Home className="h-4 w-4 shrink-0" aria-hidden="true" />
            Till Registrerade
          </button>
        </div>

        <p className="text-sm text-slate-700">
          Tryck Enter för att starta Patient {nextNumber}. Ingen ny patient skapas förrän du startar.
        </p>
      </div>
    </section>
  );
}
