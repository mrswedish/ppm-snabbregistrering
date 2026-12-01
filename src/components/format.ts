import { getCatalog, type Question } from '../domain/catalog';
import type { MergeResult } from '../domain/dataChanges';
import type { Answer, ModuleId } from '../domain/types';

export const MONTHS_SV = [
  'januari', 'februari', 'mars', 'april', 'maj', 'juni',
  'juli', 'augusti', 'september', 'oktober', 'november', 'december',
];

/** Innevarande månad i lokal tid som ÅÅÅÅ-MM. */
export function currentMonth(): string {
  return new Date().toLocaleDateString('sv-SE').slice(0, 7);
}

/** Formaterar ÅÅÅÅ-MM som "november 2026" och lämnar hela datum (ÅÅÅÅ-MM-DD) som de är. */
export function formatPeriod(value: string): string {
  const match = value.match(/^(\d{4})-(\d{2})$/);
  if (!match) return value;
  const month = MONTHS_SV[Number(match[2]) - 1];
  return month ? `${month} ${match[1]}` : value;
}

/** Formaterar ett datum eller intervall ("2026-09 – 2026-11") för rubriker. */
export function formatPeriodRange(value: string): string {
  return value.split(' – ').map(formatPeriod).join(' – ');
}

export const moduleLabels = (moduler: ModuleId[]) =>
  getCatalog().modules.filter(m => moduler.includes(m.id)).map(m => m.label).join(', ');

/** Svaret som text för granskningen. */
export function answerText(question: Question, answer: Answer | undefined): string {
  const label = (id: string) => question.options.find(o => o.id === id)?.label ?? id;
  if (question.type === 'text' && (answer === undefined || answer.kind === 'text' || answer.kind === 'skipped')) {
    return answer?.kind === 'text' && answer.text.trim() ? answer.text : 'Ingen kommentar';
  }
  switch (answer?.kind) {
    case 'choice':
      return label(answer.value);
    case 'multi':
      if (answer.values.length === 0) return 'Inga';
      return answer.values
        .map(v => {
          const hasText = question.options.find(o => o.id === v)?.hasText;
          return hasText && answer.other ? `${label(v)}: ${answer.other}` : label(v);
        })
        .join('; ');
    default:
      return 'Ej besvarad';
  }
}

export function mergeMessage({ added, updated, renumbered }: MergeResult): string {
  const start = `Sammanslagningen är klar. Tillagda: ${added}. Uppdaterade: ${updated}.`;
  if (renumbered.length === 0) return `${start} Ingen inläst patient fick nytt nummer.`;
  const who = renumbered.length === 1
    ? '1 inläst patient'
    : `${renumbered.length} inlästa patienter`;
  const list = renumbered.map(r => `${r.from} → ${r.to}`).join(', ');
  return `${start} ${who} fick nytt nummer, eftersom numret redan fanns: ${list}.`;
}

/** Beskrivningen i dialogen innan en fråga hoppas över. */
export function skipQuestion({ replaces, lost, typed }: { replaces: boolean; lost: number; typed: boolean }): string {
  const parts: string[] = [];
  if (replaces) {
    if (lost === 0) parts.push('Det sparade svaret tas bort.');
    else if (lost === 1) parts.push('Det sparade svaret tas bort, och även svaret på 1 följdfråga.');
    else parts.push(`Det sparade svaret tas bort, och även svaren på ${lost} följdfrågor.`);
  }
  if (typed) parts.push('Det du har skrivit sparas inte.');
  return parts.join(' ');
}
