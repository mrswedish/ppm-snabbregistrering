// Sammanställningens tabeller. Bara sparade patienter med valt område räknas.
import { getCatalog, type Catalog, type Question } from './catalog';
import { countDemo } from './demo';
import { isAnswered, visibleSteps, type Step } from './flow';
import type { Answer, Answers, ModuleId, Patient, StepKey } from './types';

export interface Cell {
  antal: number;
  procent: number | null; // en decimal, null om basen är 0
}

export interface ReportRow {
  label: string;
  celler: Cell[];
  total: Cell;
}

export interface ReportTable {
  key: StepKey;
  module: ModuleId;
  titel: string;
  kolumner: string[];
  rader: ReportRow[];
  besvarade: number[];
  besvaradeTotal: number;
  ejBesvarade: number[];
  ejBesvaradeTotal: number;
}

type GroupBy = 'enhet' | 'sjukhus';

/** Bygger svar som öppnar alla följdfrågor och tre PVK i aktuell katalog. */
function openAllAnswers(catalog: Catalog, module: ModuleId): Answers {
  const answers: Answers = {};
  const ids = catalog.moduleQuestionIds[module] ?? [];
  for (const id of ids) {
    const q = catalog.questions[id];
    if (q?.showIf) answers[q.showIf.id] = { kind: 'choice', value: q.showIf.equals };
  }
  if (ids.includes('I6')) {
    answers.I5 = { kind: 'choice', value: 'ja' };
    answers.I6 = { kind: 'choice', value: '3' };
    for (const pvkId of catalog.pvkQuestionIds) {
      const q = catalog.questions[pvkId];
      if (q?.showIf) {
        for (const n of [1, 2, 3] as const) {
          answers[`PVK${n}.${q.showIf.id}`] = { kind: 'choice', value: q.showIf.equals };
        }
      }
    }
  }
  return answers;
}

const counted = (patienter: Patient[], module: ModuleId) =>
  patienter.filter(p => p.status === 'sparad' && p.moduler.includes(module));

const stepsIn = (patient: Patient, module: ModuleId) =>
  visibleSteps(patient.moduler, patient.svar).filter(s => s.question.module === module);

const title = ({ question, pvk }: Step) => (pvk ? `PVK${pvk}: ${question.label}` : question.label);

const percent = (antal: number, bas: number) =>
  bas === 0 ? null : Math.round((antal * 1000) / bas) / 10;

/** Delar upp patienterna i namngivna grupper, sorterade på namn. */
function groupPatients(patienter: Patient[], groupBy: GroupBy) {
  const groups = new Map<string, { namn: string; sjukhus: string; patienter: Patient[] }>();
  for (const patient of patienter) {
    const { sjukhus } = patient;
    const namn = patient[groupBy];
    const id = JSON.stringify([sjukhus, namn]);
    const group = groups.get(id) ?? { namn, sjukhus, patienter: [] };
    group.patienter.push(patient);
    groups.set(id, group);
  }
  const all = [...groups.values()];
  return all
    .map(group => ({
      // Samma enhetsnamn på flera sjukhus kräver sjukhuset för att gå att skilja åt.
      label: groupBy === 'enhet' && all.filter(g => g.namn === group.namn).length > 1
        ? `${group.namn} (${group.sjukhus})`
        : group.namn,
      patienter: group.patienter,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'sv'));
}

/** Raderna i en tabell: etikett och villkoret för att ett svar hör dit. */
function rowsFor({ type, options, allowNone }: Question) {
  const rows = options.map(({ id, label }) => ({
    label,
    matches: (answer: Answer) =>
      (answer.kind === 'choice' && answer.value === id) ||
      (answer.kind === 'multi' && answer.values.includes(id)),
  }));
  if (type === 'multi' && allowNone) {
    rows.push({
      label: 'Inga',
      matches: answer => answer.kind === 'multi' && answer.values.length === 0,
    });
  }
  return rows;
}

export function buildReport(patienter: Patient[], groupBy: GroupBy, module: ModuleId): ReportTable[] {
  const groups = groupPatients(counted(patienter, module), groupBy);

  // Per grupp och fråga: antal som fått frågan och deras svar.
  const tallies = groups.map(group => {
    const tally = new Map<StepKey, { visade: number; svar: Answer[] }>();
    for (const patient of group.patienter) {
      for (const { key } of stepsIn(patient, module)) {
        const entry = tally.get(key) ?? { visade: 0, svar: [] };
        entry.visade++;
        const answer = patient.svar[key];
        if (answer && isAnswered(answer)) entry.svar.push(answer);
        tally.set(key, entry);
      }
    }
    return tally;
  });

  const catalog = getCatalog();
  return visibleSteps([module], openAllAnswers(catalog, module), catalog, true)
    .filter(step => step.question.type !== 'text' && tallies.some(t => t.has(step.key)))
    .map(step => {
      const entries = tallies.map(t => t.get(step.key) ?? { visade: 0, svar: [] });
      const besvarade = entries.map(e => e.svar.length);
      const ejBesvarade = entries.map(e => e.visade - e.svar.length);
      const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
      const besvaradeTotal = sum(besvarade);

      const rader = rowsFor(step.question).map(({ label, matches }) => {
        const antal = entries.map(e => e.svar.filter(matches).length);
        const total = sum(antal);
        return {
          label,
          celler: antal.map((n, i) => ({ antal: n, procent: percent(n, besvarade[i]) })),
          total: { antal: total, procent: percent(total, besvaradeTotal) },
        };
      });

      return {
        key: step.key,
        module,
        titel: title(step),
        kolumner: groups.map(g => g.label),
        rader,
        besvarade,
        besvaradeTotal,
        ejBesvarade,
        ejBesvaradeTotal: sum(ejBesvarade),
      };
    });
}

/** Mätdatum för patienterna som räknas: ett datum, ett intervall eller null. */
export function measurementDates(patienter: Patient[], module: ModuleId): string | null {
  const dates = counted(patienter, module).map(p => p.datum).sort();
  if (dates.length === 0) return null;
  const first = dates[0];
  const last = dates[dates.length - 1];
  return first === last ? first : `${first} – ${last}`;
}

/** Antalet övningspatienter bland dem som räknas. */
export function demoCount(patienter: Patient[], module: ModuleId): number {
  return countDemo(counted(patienter, module));
}

export function patientsPerHospital(
  patienter: Patient[], module: ModuleId,
): { sjukhus: string; antal: number; procent: number }[] {
  const included = counted(patienter, module);
  return groupPatients(included, 'sjukhus').map(group => ({
    sjukhus: group.label,
    antal: group.patienter.length,
    procent: percent(group.patienter.length, included.length)!, // en grupp är aldrig tom
  }));
}

function patientComments(patient: Patient, module: ModuleId) {
  return stepsIn(patient, module).flatMap(step => {
    const answer = patient.svar[step.key];
    let fraga = title(step);
    let text = '';
    if (answer?.kind === 'text') {
      text = answer.text;
    } else if (answer?.kind === 'multi' && answer.values.includes('annat')) {
      fraga = `${fraga} (Annat)`;
      text = answer.other ?? '';
    }
    return text.trim() ? [{ nummer: patient.nummer, fraga, text: text.trim() }] : [];
  });
}

export function comments(
  patienter: Patient[], module: ModuleId,
): { enhet: string; poster: { nummer: number; fraga: string; text: string }[] }[] {
  return groupPatients(counted(patienter, module), 'enhet')
    .map(group => ({
      enhet: group.label,
      poster: [...group.patienter]
        .sort((a, b) => a.nummer - b.nummer)
        .flatMap(patient => patientComments(patient, module)),
    }))
    .filter(group => group.poster.length > 0);
}

/** 92.8 -> '92,8', null -> '–' */
export function formatPercent(p: number | null): string {
  return p === null ? '–' : p.toFixed(1).replace('.', ',');
}
