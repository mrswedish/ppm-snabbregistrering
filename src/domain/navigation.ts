// Vart flödet går efter ett svar eller en överhoppning.
import { nextStepKey, visibleSteps } from './flow';
import type { Patient, StepKey } from './types';

/**
 * Nästa steg, eller null när granskningen står på tur. reviewKeys är stegen som syntes när
 * användaren lämnade granskningen (null utanför granskningen). Därifrån ställs bara frågor som
 * har tillkommit sedan dess, alla i ordning, även när äldre steg ligger emellan (PVK1 före ett
 * nytt PVK2-block). Sedan går flödet tillbaka.
 */
export function stepAfterAnswer(
  patient: Patient, answered: StepKey, reviewKeys: ReadonlySet<StepKey> | null,
): StepKey | null {
  if (!reviewKeys) return nextStepKey(patient, answered);
  const steps = visibleSteps(patient.moduler, patient.svar);
  const index = steps.findIndex(s => s.key === answered);
  if (index === -1) return null;
  return steps.slice(index + 1).find(s => !reviewKeys.has(s.key))?.key ?? null;
}
