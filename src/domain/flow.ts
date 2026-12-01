import { getCatalog, type Catalog, type Question } from './catalog';
import type {
  Answer, Answers, MainQuestionId, ModuleId, Patient, PvkNo, PvkQuestionId, StepKey,
} from './types';

export interface Step {
  key: StepKey;
  question: Question;
  pvk?: PvkNo;
}

/** Modulerna i katalogens ordning. */
const ordered = (moduler: ModuleId[], catalog: Catalog) =>
  catalog.modules.map(m => m.id).filter(id => moduler.includes(id));

export function visibleSteps(
  moduler: ModuleId[],
  svar: Answers,
  catalog: Catalog = getCatalog(),
  includeArchived = false,
): Step[] {
  const steps: Step[] = [];
  const visible = new Set<StepKey>();
  const choice = (key: StepKey) => {
    const answer = svar[key];
    return visible.has(key) && answer?.kind === 'choice' ? answer.value : undefined;
  };

  // Föräldern kommer alltid före följdfrågan, så ett varv räcker.
  const add = (id: MainQuestionId | PvkQuestionId, pvk?: PvkNo) => {
    const question = catalog.questions[id];
    if (!question) return;
    const toKey = (qid: MainQuestionId | PvkQuestionId) =>
      (pvk ? `PVK${pvk}.${qid}` : qid) as StepKey;
    const key = toKey(id);
    // Arkiverade frågor döljs för nya svar, men visas om patienten redan har ett sparat svar på den.
    if (question.archived && !includeArchived && !(key in svar)) return;
    const { showIf } = question;
    if (showIf && choice(toKey(showIf.id)) !== showIf.equals) return;
    visible.add(key);
    steps.push(pvk ? { key, question, pvk } : { key, question });
  };

  for (const module of ordered(moduler, catalog)) {
    const ids = catalog.moduleQuestionIds[module] ?? [];
    for (const id of ids) {
      add(id);
      if (id !== 'I6') continue;
      const antal = Number(choice('I6') ?? 0);
      for (const pvk of ([1, 2, 3] as const).filter(n => n <= antal)) {
        for (const pvkId of catalog.pvkQuestionIds) add(pvkId, pvk);
      }
    }
  }
  return steps;
}

/** Behåller bara svar på frågor som visas. */
function prune(moduler: ModuleId[], svar: Answers, catalog: Catalog = getCatalog()): Answers {
  const result: Answers = {};
  for (const { key } of visibleSteps(moduler, svar, catalog)) {
    if (svar[key]) result[key] = svar[key];
  }
  return result;
}

export function setAnswer(patient: Patient, key: StepKey, answer: Answer): Patient {
  const svar = prune(patient.moduler, { ...patient.svar, [key]: answer });
  return { ...patient, svar, andrad: new Date().toISOString() };
}

export function setModules(patient: Patient, moduler: ModuleId[]): Patient {
  const catalog = getCatalog();
  const next = ordered(moduler, catalog);
  if (next.length === 0) throw new Error('Minst ett område måste vara valt.');
  return { ...patient, moduler: next, svar: prune(next, patient.svar, catalog), andrad: new Date().toISOString() };
}

/** Nästa synliga steg, eller null när granskningen står på tur. */
export function nextStepKey(patient: Patient, after: StepKey): StepKey | null {
  const steps = visibleSteps(patient.moduler, patient.svar);
  const index = steps.findIndex(s => s.key === after);
  return index === -1 ? null : (steps[index + 1]?.key ?? null);
}

export function resumeStepKey(patient: Patient): StepKey | null {
  return visibleSteps(patient.moduler, patient.svar).find(s => !patient.svar[s.key])?.key ?? null;
}

export function isAnswered(answer: Answer | undefined): boolean {
  if (!answer || answer.kind === 'skipped') return false;
  return answer.kind !== 'text' || answer.text.trim() !== '';
}

/** Synliga frågor utan svar. Fritext är valfri och räknas inte. */
export function unansweredSteps(patient: Patient): Step[] {
  return visibleSteps(patient.moduler, patient.svar)
    .filter(s => s.question.type !== 'text' && !isAnswered(patient.svar[s.key]));
}
