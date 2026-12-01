// Filutbyte: JSON-export och import, sammanslagning och CSV.
import { getCatalog, type Question } from './catalog';
import { isDemo } from './demo';
import { isAnswered, visibleSteps } from './flow';
import { parseAppData } from './storage';
import type { Answer, AppData, Patient, StepKey } from './types';

export function toJson(data: AppData): string {
  return JSON.stringify(data, null, 2);
}

export function fromJson(text: string): ReturnType<typeof parseAppData> {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Filen är inte giltig JSON.' };
  }
  return parseAppData(input);
}

/** En inläst patient som fick ett nytt nummer eftersom numret redan fanns. */
export interface Renumbered {
  id: string;
  from: number;
  to: number;
}

/**
 * Matchar på id. Vid känt id vinner den senast ändrade, men det lokala numret behålls, liksom
 * de lokala inställningarna. Resultatet måste godtas av parseAppData, annars går det inte att
 * läsa in igen efter att det har sparats.
 */
export function mergeData(
  current: AppData, incoming: AppData,
): { data: AppData; added: number; updated: number; renumbered: Renumbered[] } {
  const patienter = [...current.patienter];
  const indexById = new Map(patienter.map((p, index) => [p.id, index]));
  const taken = new Set(patienter.map(p => p.nummer));
  // Ett nytt nummer får inte heller krocka med en inkommande patient som läggs till senare.
  const reserved = new Set([...patienter, ...incoming.patienter].map(p => p.nummer));
  // Börjar vid nastaNummer så att borttagna patienters nummer inte delas ut igen.
  let free = current.nastaNummer;
  let added = 0;
  let updated = 0;
  const renumbered: Renumbered[] = [];

  for (const patient of incoming.patienter) {
    const index = indexById.get(patient.id);
    if (index !== undefined) {
      const local = patienter[index];
      if (Date.parse(patient.andrad) > Date.parse(local.andrad)) {
        patienter[index] = { ...patient, nummer: local.nummer };
        updated++;
      }
      continue;
    }
    let { nummer } = patient;
    if (taken.has(nummer)) {
      while (reserved.has(free)) free++;
      nummer = free;
      reserved.add(nummer);
      renumbered.push({ id: patient.id, from: patient.nummer, to: nummer });
    }
    taken.add(nummer);
    indexById.set(patient.id, patienter.length);
    patienter.push({ ...patient, nummer });
    added++;
  }

  return {
    data: {
      ...current,
      patienter,
      nastaNummer: patienter.reduce((max, p) => Math.max(max, p.nummer + 1), current.nastaNummer),
      andringarSedanExport: current.andringarSedanExport + added + updated,
    },
    added,
    updated,
    renumbered,
  };
}

interface Column {
  header: string;
  /** Tom cell om frågan inte har visats. */
  value: (shown: Set<StepKey>, svar: Patient['svar']) => string;
}

const jaNej = (value: boolean) => (value ? 'Ja' : 'Nej');

function questionColumns(key: StepKey, name: string, question: Question): Column[] {
  const column = (header: string, read: (answer: Answer) => string): Column => ({
    header,
    value: (shown, svar) => {
      if (!shown.has(key)) return '';
      const answer = svar[key];
      if (isAnswered(answer)) return read(answer!);
      // Fritext är valfri: utan text är cellen tom.
      return question.type === 'text' ? '' : 'Ej besvarad';
    },
  });
  const label = (id: string) => question.options.find(o => o.id === id)?.label ?? '';

  if (question.type !== 'multi') {
    return [column(`${name}: ${question.label}`, answer => {
      if (answer.kind === 'text') return answer.text;
      return answer.kind === 'choice' ? label(answer.value) : '';
    })];
  }

  const values = (answer: Answer) => (answer.kind === 'multi' ? answer.values : []);
  const columns = question.options.map(option =>
    column(`${name}: ${option.label}`, answer => jaNej(values(answer).includes(option.id))));
  if (question.allowNone) {
    columns.push(column(`${name}: Inga`, answer => jaNej(values(answer).length === 0)));
  }
  for (const option of question.options.filter(o => o.hasText)) {
    columns.push(column(`${name}: ${option.label}, text`,
      answer => (answer.kind === 'multi' ? (answer.other ?? '') : '')));
  }
  return columns;
}

/** Alla frågor i registreringens ordning, med PVK-blocken efter I6. */
function allColumns(): Column[] {
  const catalog = getCatalog();
  const pvkQuestions = catalog.pvkQuestionIds
    .map(id => catalog.questions[id])
    .filter((q): q is Question => q !== undefined);

  return catalog.modules.flatMap(mod => {
    const ids = catalog.moduleQuestionIds[mod.id] ?? [];
    return ids.flatMap(id => {
      const question = catalog.questions[id];
      if (!question) return [];
      const columns = questionColumns(question.id, question.id, question);
      if (question.id !== 'I6') return columns;
      return columns.concat(([1, 2, 3] as const).flatMap(pvk => pvkQuestions.flatMap(
        q => questionColumns(`PVK${pvk}.${q.id}`, `PVK${pvk} ${q.id}`, q),
      )));
    });
  });
}

/** Övningspatienter ska gå att känna igen även i Excel. */
function statusText(patient: Patient): string {
  if (isDemo(patient)) {
    return `${patient.status === 'sparad' ? 'Sparad' : 'Påbörjad'} (övningsdata)`;
  }
  return patient.status === 'sparad' ? 'Sparad' : 'Utkast';
}

/** Excel tolkar en cell som börjar så här som en formel. Apostrofen gör den till text. */
function csvCell(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toCsv(patienter: Patient[]): string {
  const columns = allColumns();
  const header = [
    'Sjukhus', 'Enhet', 'Mätdatum', 'Patient', 'Status', ...columns.map(c => c.header),
  ];
  const rows = patienter.map(p => {
    const shown = new Set(visibleSteps(p.moduler, p.svar).map(s => s.key));
    return [
      p.sjukhus, p.enhet, p.datum, String(p.nummer), statusText(p),
      ...columns.map(c => c.value(shown, p.svar)),
    ];
  });
  // BOM gör att Excel läser filen som UTF-8, så att å, ä och ö blir rätt.
  return '﻿' + [header, ...rows].map(row => row.map(csvCell).join(';')).join('\r\n');
}

export function fileName(ext: 'json' | 'csv', datum: string): string {
  return `ppm-snabbregistrering-${datum}.${ext}`;
}

export function download(content: string, name: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
