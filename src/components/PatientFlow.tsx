// Frågeflödet för en patient: en fråga i taget och sedan granskningen.
// Varje ändring skickas som en avsikt (PatientEdit) och körs av butiken på senast lagrade data.
// Flödet läser sedan den patient som butiken gav tillbaka, aldrig en egen kopia.
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { getCatalog } from '../domain/catalog';
import { answerEdit, lostFollowUps, moduleEdit, saveEdit, type PatientEdit } from '../domain/edits';
import { isAnswered, resumeStepKey, visibleSteps } from '../domain/flow';
import { stepAfterAnswer } from '../domain/navigation';
import type { Answer, ModuleId, Patient, StepKey } from '../domain/types';
import { AccessibleModal } from './AccessibleModal';
import { ProgressSidebarCard, moduleStyle } from './CategoryBanner';
import { formatPeriod } from './format';
import { QuestionScreen, type Draft } from './QuestionScreen';
import { ReviewScreen } from './ReviewScreen';
import { DANGER_BUTTON, SECONDARY_BUTTON } from './styles';

interface PatientFlowProps {
  patient: Patient;
  /** Kör ändringen och ger patienten som den blev, eller undefined om den inte längre finns. */
  onChange(edit: PatientEdit): Patient | undefined;
  onSaved(openNext: boolean): void;
  onClose(): void;
  /** Där flödet ska börja, till exempel där användaren var innan fliken byttes. */
  initialView?: FlowView;
  /** Sätts av flödet. Används av appen innan den byter flik. */
  controlRef?: RefObject<FlowControl | null>;
  /** Tillåtna mätningar för avdelningen (alla om utelämnad). */
  allowedModules?: ModuleId[];
}

export interface FlowControl {
  /**
   * Sparar det som står i frågan, som när användaren går till ett annat steg. Ger var flödet
   * står, eller null om texten liknar personuppgifter och flödet måste vara kvar.
   */
  suspend(): FlowView | null;
}

export type FlowView = View;

type View =
  /** reviewKeys: stegen som syntes när användaren lämnade granskningen, annars null. */
  | { kind: 'question'; key: StepKey; reviewKeys: StepKey[] | null }
  | { kind: 'review' };

const resumeView = (patient: Patient): View => {
  const key = resumeStepKey(patient);
  return key ? { kind: 'question', key, reviewKeys: null } : { kind: 'review' };
};

export function PatientFlow({
  patient, onChange, onSaved, onClose, initialView, controlRef, allowedModules,
}: PatientFlowProps) {
  const [view, setView] = useState<View>(() => initialView ?? resumeView(patient));
  const [pendingModule, setPendingModule] = useState<{ id: ModuleId; lost: number } | null>(null);
  const draftRef = useRef<(() => Draft) | null>(null);
  const closePendingModule = useCallback(() => setPendingModule(null), []);

  const steps = visibleSteps(patient.moduler, patient.svar);
  const step = view.kind === 'question' ? steps.find(s => s.key === view.key) : undefined;

  /** Sparar det som står i frågan och går sedan vidare. Ett personnummer stoppar bytet. */
  const leave = (go: (current: Patient) => void): boolean => {
    const draft = draftRef.current?.() ?? { kind: 'none' };
    if (draft.kind === 'blocked') return false;
    let current = patient;
    if (draft.kind === 'answer' && view.kind === 'question') {
      const next = onChange(answerEdit(view.key, draft.answer));
      if (!next) return false;
      current = next;
    }
    draftRef.current = null;
    go(current);
    return true;
  };

  useLayoutEffect(() => {
    if (!controlRef) return;
    const control: FlowControl = {
      suspend: () => (leave(() => {}) ? view : null),
    };
    controlRef.current = control;
    return () => {
      if (controlRef.current === control) controlRef.current = null;
    };
  });

  // Steget kan ha försvunnit, till exempel när ett område slagits av eller en annan flik ändrat svar.
  if (view.kind === 'question' && !step) {
    setView(resumeView(patient));
    return null;
  }

  const answer = (key: StepKey, value: Answer) => {
    const current = onChange(answerEdit(key, value));
    if (!current) return;
    draftRef.current = null;
    const reviewKeys = view.kind === 'question' ? view.reviewKeys : null;
    // Från granskningen: alla nya följdfrågor i ordning, sedan tillbaka.
    const next = stepAfterAnswer(current, key, reviewKeys ? new Set(reviewKeys) : null);
    setView(next ? { kind: 'question', key: next, reviewKeys } : { kind: 'review' });
  };

  const back = () => leave(current => {
    if (view.kind !== 'question') return;
    if (view.reviewKeys) {
      setView({ kind: 'review' });
      return;
    }
    const all = visibleSteps(current.moduler, current.svar);
    const index = all.findIndex(s => s.key === view.key);
    if (index <= 0) onClose();
    else setView({ kind: 'question', key: all[index - 1].key, reviewKeys: null });
  });

  const jump = (target: StepKey | 'review') => leave(() => {
    setView(target === 'review' ? { kind: 'review' } : { kind: 'question', key: target, reviewKeys: null });
  });

  const toggleModule = (id: ModuleId) => {
    leave(current => {
      const on = !current.moduler.includes(id);
      if (!on) {
        const preview = moduleEdit(id, false)(current);
        const lost = (Object.keys(current.svar) as StepKey[])
          .filter(k => !(k in preview.svar) && isAnswered(current.svar[k])).length;
        if (lost > 0) {
          setPendingModule({ id, lost });
          return;
        }
      }
      onChange(moduleEdit(id, on));
    });
  };

  const catalogModules = getCatalog().modules;
  const pvkTotal = patient.svar.I6?.kind === 'choice' ? Number(patient.svar.I6.value) : 0;
  const pendingLabel = catalogModules.find(m => m.id === pendingModule?.id)?.label ?? '';
  const stepIndex = step ? steps.findIndex(s => s.key === step.key) : -1;
  const isQuestionView = view.kind === 'question' && step !== undefined;

  const patientCard = (
    <div className="space-y-3 rounded-xl border border-slate-300 bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-base font-bold text-slate-950">
            Patient {patient.nummer}
            <span className="ml-2 text-xs font-medium text-slate-700">
              {patient.status === 'sparad' ? 'Sparad' : 'Påbörjad'}
            </span>
          </p>
          <p className="mt-0.5 text-xs text-slate-700">
            {patient.enhet} · <span className="font-semibold capitalize">{formatPeriod(patient.datum)}</span>
          </p>
        </div>
      </div>

      <div className="space-y-1.5 border-t border-slate-200 pt-3">
        <p className="text-xs font-semibold tracking-wide text-slate-600 uppercase">Områden för patienten</p>
        <div role="group" aria-label="Områden för patienten" className="flex flex-wrap gap-1.5">
          {catalogModules.filter(m => (!m.archived || patient.moduler.includes(m.id)) && (!allowedModules || allowedModules.includes(m.id) || patient.moduler.includes(m.id))).map(m => {
            const selected = patient.moduler.includes(m.id);
            const activeHere = isQuestionView && step.question.module === m.id;
            const last = selected && patient.moduler.length === 1;
            const modStyle = moduleStyle(m.id);
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={selected}
                disabled={last}
                title={last ? 'Minst ett område måste vara valt.' : undefined}
                onClick={() => toggleModule(m.id)}
                className={`inline-flex min-h-[38px] items-center rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                  activeHere
                    ? `${modStyle.badge} border-transparent`
                    : selected
                      ? 'border-teal-800/50 bg-teal-50 text-teal-950'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                } disabled:cursor-not-allowed`}
              >
                {selected && <span aria-hidden="true" className="mr-1">✓</span>}
                {m.label}
              </button>
            );
          })}
        </div>
        {patient.moduler.length === 1 && (
          <p className="text-xs text-slate-700">Minst ett område måste vara valt.</p>
        )}
      </div>

      <div className="border-t border-slate-200 pt-3">
        <button type="button" onClick={() => leave(() => onClose())} className={`${SECONDARY_BUTTON} w-full`}>
          Till startsidan
        </button>
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_310px] lg:items-start">
        <div className="min-w-0">
          {isQuestionView ? (
            <QuestionScreen
              key={step.key}
              step={step}
              answer={patient.svar[step.key]}
              pvkTotal={pvkTotal}
              period={formatPeriod(patient.datum)}
              steps={steps}
              svar={patient.svar}
              skipLoss={lostFollowUps(patient, step.key, { kind: 'skipped' })}
              lossFor={value => lostFollowUps(patient, step.key, value)}
              backLabel={view.reviewKeys ? 'Tillbaka till granskningen' : 'Tillbaka'}
              draftRef={draftRef}
              onAnswer={value => answer(step.key, value)}
              onBack={back}
              onJump={jump}
            />
          ) : (
            <ReviewScreen
              patient={patient}
              onOpen={key => setView({ kind: 'question', key, reviewKeys: steps.map(s => s.key) })}
              onBack={() => {
                const last = steps[steps.length - 1];
                if (last) setView({ kind: 'question', key: last.key, reviewKeys: null });
              }}
              onSave={openNext => {
                if (!onChange(saveEdit())) return;
                onSaved(openNext);
              }}
            />
          )}
        </div>

        <aside aria-label="Patient och framsteg" className="space-y-4 lg:sticky lg:top-4">
          {patientCard}
          {isQuestionView && (
            <ProgressSidebarCard
              step={step}
              steps={steps}
              index={stepIndex}
              pvkTotal={pvkTotal}
              onPause={() => leave(() => onClose())}
            />
          )}
        </aside>
      </div>

      <AccessibleModal
        isOpen={pendingModule !== null}
        title={`Slå av ${pendingLabel}?`}
        description={pendingModule?.lost === 1
          ? '1 svar i området tas bort.'
          : `${pendingModule?.lost ?? 0} svar i området tas bort.`}
        onClose={closePendingModule}
      >
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={closePendingModule} className={SECONDARY_BUTTON}>
            Avbryt
          </button>
          <button
            type="button"
            onClick={() => {
              if (pendingModule) onChange(moduleEdit(pendingModule.id, false));
              closePendingModule();
            }}
            className={DANGER_BUTTON}
          >
            Ja, ta bort svaren
          </button>
        </div>
      </AccessibleModal>
    </div>
  );
}
