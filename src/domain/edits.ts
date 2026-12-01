// Ändringar av en patient, uttryckta som avsikter. Butiken kan köra en ändring igen på nyare
// data (en annan flik kan ha ändrat områden eller svar). Därför slås patienten upp på id i den
// data ändringen körs på, och en ändring som inte längre passar gör ingenting. Ändringarna är
// rena, kastar aldrig och ger samma resultat varje gång: tidpunkten bestäms när de skapas.
import type { Question } from './catalog';
import { isAnswered, setAnswer, setModules, visibleSteps } from './flow';
import { parseAppData } from './storage';
import type { Change } from './store';
import type { Answer, AppData, ModuleId, Patient, StepKey } from './types';
import { validateNoPersonalData } from '../utils/gdpr';

/** Returnerar samma objekt när ingenting ska ändras. */
export type PatientEdit = (patient: Patient) => Patient;

/** andrad måste bli nyare än den lagrade, annars väljer en sammanslagning fel version. */
function bump(patient: Patient, at: string): string {
  return Date.parse(at) > Date.parse(patient.andrad)
    ? at
    : new Date(Date.parse(patient.andrad) + 1).toISOString();
}

/** Bara patienter som parseAppData godtar får sparas. */
function isLoadable(patient: Patient): boolean {
  const data: AppData = {
    schema: 'ppm-snabb/1', settings: null, patienter: [patient],
    nastaNummer: patient.nummer + 1, andringarSedanExport: 0, senasteExport: null,
  };
  return parseAppData(JSON.parse(JSON.stringify(data))).ok;
}

export function patientChange(id: string, edit: PatientEdit): Change {
  return data => {
    const current = data.patienter.find(p => p.id === id);
    if (!current) return data;
    let next: Patient;
    try {
      next = edit(current);
    } catch {
      return data;
    }
    if (next === current || !isLoadable(next)) return data;
    return {
      ...data,
      patienter: data.patienter.map(p => (p.id === id ? next : p)),
      andringarSedanExport: data.andringarSedanExport + 1,
    };
  };
}

const hasPersonalData = (text: string) => !validateNoPersonalData(text).valid;

/** Svaret i den form det sparas, eller null om det inte får sparas för frågan. */
export function normalizeAnswer(question: Question, answer: Answer): Answer | null {
  switch (answer.kind) {
    case 'skipped':
      return { kind: 'skipped' };
    case 'text':
      return question.type === 'text' && !hasPersonalData(answer.text)
        ? { kind: 'text', text: answer.text }
        : null;
    case 'choice':
      return question.type === 'single' && question.options.some(o => o.id === answer.value)
        ? { kind: 'choice', value: answer.value }
        : null;
    case 'multi': {
      if (question.type !== 'multi') return null;
      const values = [...new Set(answer.values)];
      const chosen = question.options.filter(o => values.includes(o.id));
      if (chosen.length !== values.length) return null;
      if (values.length === 0 && !question.allowNone) return null;
      if (values.length > 1 && chosen.some(o => o.exclusive)) return null;
      // Svarens ordning följer katalogen.
      const ordered = chosen.map(o => o.id);
      const other = answer.other?.trim();
      if (!other || !chosen.some(o => o.hasText)) return { kind: 'multi', values: ordered };
      if (hasPersonalData(other)) return null;
      return { kind: 'multi', values: ordered, other };
    }
  }
}

const sameAnswer = (a: Answer | undefined, b: Answer) =>
  a !== undefined && JSON.stringify(a) === JSON.stringify(b);

export function answerEdit(key: StepKey, answer: Answer, at = new Date().toISOString()): PatientEdit {
  return patient => {
    const step = visibleSteps(patient.moduler, patient.svar).find(s => s.key === key);
    if (!step) return patient;
    const normalized = normalizeAnswer(step.question, answer);
    if (!normalized || sameAnswer(patient.svar[key], normalized)) return patient;
    return { ...setAnswer(patient, key, normalized), andrad: bump(patient, at) };
  };
}

/**
 * Antal besvarade följdfrågor som skulle tas bort om `answer` sparades för `key`.
 * Överhoppade frågor och tom fritext räknas inte.
 */
export function lostFollowUps(patient: Patient, key: StepKey, answer: Answer): number {
  const next = answerEdit(key, answer)(patient);
  return (Object.keys(patient.svar) as StepKey[])
    .filter(k => k !== key && !(k in next.svar) && isAnswered(patient.svar[k])).length;
}

export function moduleEdit(module: ModuleId, on: boolean, at = new Date().toISOString()): PatientEdit {
  return patient => {
    if (patient.moduler.includes(module) === on) return patient;
    const moduler = on ? [...patient.moduler, module] : patient.moduler.filter(m => m !== module);
    if (moduler.length === 0) return patient;
    return { ...setModules(patient, moduler), andrad: bump(patient, at) };
  };
}

export function saveEdit(at = new Date().toISOString()): PatientEdit {
  return patient => (patient.status === 'sparad'
    ? patient
    : { ...patient, status: 'sparad', andrad: bump(patient, at) });
}
