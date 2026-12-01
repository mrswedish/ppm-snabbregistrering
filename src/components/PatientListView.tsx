import { useCallback, useState } from 'react';
import { isDemo } from '../domain/demo';
import { resumeStepKey, unansweredSteps, visibleSteps } from '../domain/flow';
import type { Patient } from '../domain/types';

function draftHint(patient: Patient): string {
  const steps = visibleSteps(patient.moduler, patient.svar);
  const nextKey = resumeStepKey(patient);
  if (!nextKey) return 'Redo att granskas';
  const idx = steps.findIndex(s => s.key === nextKey);
  if (idx === -1) return 'Påbörjad';
  const step = steps[idx];
  return `Nästa: ${step.question.tag} (fråga ${idx + 1} av ${steps.length})`;
}
import { AccessibleModal } from './AccessibleModal';
import { formatPeriod, moduleLabels } from './format';
import { DANGER_BUTTON, DANGER_OUTLINE_BUTTON, SECONDARY_BUTTON } from './styles';

interface PatientListViewProps {
  patienter: Patient[];
  onOpen(id: string): void;
  onDelete(id: string): void;
}

const HEADERS = ['Patient', 'Enhet', 'Mätmånad', 'Områden', 'Status', 'Obesvarade'];

export function PatientListView({ patienter, onOpen, onDelete }: PatientListViewProps) {
  const [pendingId, setPendingId] = useState<string | null>(null);
  // Uppslag på id: har patienten tagits bort i en annan flik stängs dialogen.
  const pending = patienter.find(p => p.id === pendingId);
  // Stabil referens, annars flyttar dialogen fokus vid varje omritning.
  const closeDialog = useCallback(() => setPendingId(null), []);

  return (
    <>
      {patienter.length === 0 ? (
        <p className="rounded-xl border border-slate-300 bg-white p-6 text-sm text-slate-700">
          Det finns inga patienter att visa.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-300 bg-white">
          <table className="w-full min-w-[700px] border-collapse text-left text-sm">
            <caption className="sr-only">Patienter</caption>
            <thead>
              <tr className="border-b border-slate-300 bg-slate-100 text-slate-900">
                {HEADERS.map(header => (
                  <th
                    key={header}
                    scope="col"
                    className={`px-3 py-2.5 font-semibold whitespace-nowrap ${header === 'Obesvarade' ? 'text-right' : ''}`}
                  >
                    {header}
                  </th>
                ))}
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">Åtgärder</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {[...patienter].sort((a, b) => a.nummer - b.nummer).map(patient => (
                <tr key={patient.id} className="hover:bg-slate-50">
                  <th scope="row" className="px-3 py-2.5 font-semibold whitespace-nowrap text-slate-950">
                    Patient {patient.nummer}
                    {isDemo(patient) && (
                      <span className="mt-1 block w-fit rounded border border-amber-800 bg-amber-50 px-1.5 text-xs font-semibold text-amber-950">
                        Övningsdata
                      </span>
                    )}
                  </th>
                  <td className="px-3 py-2.5 text-slate-900">{patient.enhet}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-slate-900 capitalize tabular-nums">{formatPeriod(patient.datum)}</td>
                  <td className="px-3 py-2.5 text-slate-900">{moduleLabels(patient.moduler)}</td>
                  <td className="px-3 py-2.5 text-slate-900">
                    {patient.status === 'sparad' ? (
                      'Sparad'
                    ) : (
                      <span>
                        <span className="font-semibold text-amber-950">Påbörjad</span>
                        <span className="block text-xs text-slate-700">{draftHint(patient)}</span>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-900 tabular-nums">{unansweredSteps(patient).length}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => onOpen(patient.id)}
                        aria-label={`${patient.status === 'utkast' ? 'Fortsätt' : 'Öppna'} Patient ${patient.nummer}`}
                        className={SECONDARY_BUTTON}
                      >
                        {patient.status === 'utkast' ? 'Fortsätt' : 'Öppna'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingId(patient.id)}
                        aria-label={`Ta bort Patient ${patient.nummer}`}
                        className={`${DANGER_OUTLINE_BUTTON} whitespace-nowrap`}
                      >
                        Ta bort
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <AccessibleModal
        isOpen={pending !== undefined}
        title={`Ta bort Patient ${pending?.nummer ?? ''}?`}
        description="Alla svar för patienten tas bort. Det går inte att ångra."
        onClose={closeDialog}
      >
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={closeDialog} className={SECONDARY_BUTTON}>
            Avbryt
          </button>
          <button
            type="button"
            onClick={() => {
              if (pending) onDelete(pending.id);
              closeDialog();
            }}
            className={DANGER_BUTTON}
          >
            Ja, ta bort patienten
          </button>
        </div>
      </AccessibleModal>
    </>
  );
}
