// Alla synliga steg på en sida. Ett tryck på ett svar öppnar frågan.
import { useEffect, useRef } from 'react';
import { AlertTriangle, CheckCircle2, Pencil } from 'lucide-react';
import { getCatalog } from '../domain/catalog';
import { isAnswered, unansweredSteps, visibleSteps } from '../domain/flow';
import { acceptsInput } from '../domain/input';
import type { Patient, StepKey } from '../domain/types';
import { answerText } from './format';
import { PAGE_HEADING, PRIMARY_BUTTON, SECONDARY_BUTTON } from './styles';

interface ReviewScreenProps {
  patient: Patient;
  onOpen(key: StepKey): void;
  onBack(): void;
  onSave(openNext: boolean): void;
}

const now = () => performance.now();
const isControl = (el: EventTarget | null) =>
  el instanceof HTMLElement && el.closest('button, a[href], summary, input, textarea, select') !== null;

export function ReviewScreen({ patient, onOpen, onBack, onSave }: ReviewScreenProps) {
  const shownAt = useRef(now());
  const headingRef = useRef<HTMLHeadingElement>(null);
  const latestOnSave = useRef(onSave);
  latestOnSave.current = onSave;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    headingRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]')) return;
      if (e.key !== 'Enter' || e.repeat || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (isControl(e.target)) return;
      e.preventDefault();
      if (acceptsInput(shownAt.current, now())) latestOnSave.current(true);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // Granskningen visas ofta direkt efter sista svaret. Ett dubbeltryck ska inte spara.
  const guard = (action: () => void) => {
    if (acceptsInput(shownAt.current, now())) action();
  };

  const steps = visibleSteps(patient.moduler, patient.svar);
  const missing = new Set(unansweredSteps(patient).map(s => s.key));

  return (
    <section className="space-y-6">
      <div className="space-y-2">
        <h1 ref={headingRef} tabIndex={-1} className={`${PAGE_HEADING} focus:outline-none`}>
          Granska Patient {patient.nummer}
        </h1>
        <p
          className={`flex items-center gap-2 text-sm font-semibold ${missing.size > 0 ? 'text-amber-900' : 'text-teal-900'}`}
        >
          {missing.size > 0
            ? <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
            : <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />}
          {missing.size === 0
            ? 'Alla frågor är besvarade.'
            : missing.size === 1 ? '1 fråga saknar svar.' : `${missing.size} frågor saknar svar.`}
        </p>
        <p className="text-sm text-slate-800">
          {patient.status === 'sparad'
            ? 'Patienten är sparad. Ändringar sparas direkt.'
            : 'Tryck på ett svar för att ändra det, eller spara direkt nedan (Enter).'}
        </p>
        <div className="flex flex-wrap gap-3 pt-1">
          <button type="button" onClick={() => guard(() => onSave(true))} className={PRIMARY_BUTTON}>
            Spara och nästa patient
          </button>
          <button type="button" onClick={() => guard(() => onSave(false))} className={SECONDARY_BUTTON}>
            Spara
          </button>
          <button type="button" onClick={() => guard(onBack)} className={SECONDARY_BUTTON}>
            Tillbaka till frågorna
          </button>
        </div>
      </div>

      {getCatalog().modules.filter(m => patient.moduler.includes(m.id)).map(module => (
        <section key={module.id} aria-labelledby={`review-${module.id}`} className="space-y-2">
          <h2 id={`review-${module.id}`} className="text-lg font-semibold text-slate-950">{module.label}</h2>
          <ul className="divide-y divide-slate-200 rounded-xl border border-slate-300 bg-white">
            {steps.filter(s => s.question.module === module.id).map(step => {
              const answer = patient.svar[step.key];
              const isMissing = missing.has(step.key);
              return (
                <li key={step.key}>
                  <button
                    type="button"
                    onClick={() => guard(() => onOpen(step.key))}
                    className="flex min-h-[44px] w-full items-start gap-3 px-4 py-2 text-left hover:bg-slate-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-medium text-slate-700">
                        {step.question.tag}{step.pvk ? ` · PVK ${step.pvk}` : ''}
                      </span>
                      <span className="block text-sm text-slate-950">{step.question.label}</span>
                      <span
                        className={`mt-1 block text-sm ${
                          isMissing ? 'font-semibold text-amber-900' : isAnswered(answer) ? 'font-semibold text-slate-950' : 'text-slate-700'
                        }`}
                      >
                        {isMissing && <AlertTriangle className="mr-1 inline h-4 w-4 align-[-2px]" aria-hidden="true" />}
                        {answerText(step.question, answer)}
                        {isMissing && <span className="sr-only"> – saknar svar</span>}
                      </span>
                    </span>
                    <Pencil className="mt-1 h-4 w-4 shrink-0 text-slate-700" aria-hidden="true" />
                    <span className="sr-only">Ändra</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <div className="space-y-2">
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => guard(() => onSave(true))} className={PRIMARY_BUTTON}>
            Spara och nästa patient
          </button>
          <button type="button" onClick={() => guard(() => onSave(false))} className={SECONDARY_BUTTON}>
            Spara
          </button>
          <button type="button" onClick={() => guard(onBack)} className={SECONDARY_BUTTON}>
            Tillbaka till frågorna
          </button>
        </div>
        <p className="text-sm text-slate-700">
          Tryck Enter för att spara och gå direkt till nästa patient.
        </p>
      </div>
    </section>
  );
}
