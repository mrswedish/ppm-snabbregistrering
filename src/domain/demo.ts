// Övningsdata för utbildning. Allt är påhittat, även kommentarerna.
import { visibleSteps, type Step } from './flow';
import { emptyData } from './storage';
import type { Answer, Answers, AppData, ModuleId, Patient } from './types';

// Sjukhus, enhet, mätdatum, områden och antal patienter.
const GROUPS: [sjukhus: string, enhet: string, datum: string, moduler: ModuleId[], antal: number][] = [
  ['Sjukhus A', 'Medicinsk vårdenhet', '2026-09-15', ['fall'], 6],
  ['Sjukhus B', 'Kirurgisk vårdavdelning', '2026-09-16', ['fall'], 5],
  ['Sjukhus C', 'Medicinsk vårdenhet', '2026-09-17', ['fall', 'mun'], 4],
  ['Sjukhus A', 'Psykiatrisk vårdenhet', '2026-10-13', ['mun'], 5],
  ['Sjukhus B', 'Psykiatrisk vårdenhet', '2026-10-14', ['mun'], 4],
  ['Sjukhus A', 'Kirurgisk vårdavdelning', '2026-10-20', ['infart'], 6],
  ['Sjukhus B', 'Medicinsk vårdenhet', '2026-10-21', ['infart'], 5],
  ['Sjukhus C', 'Kirurgisk vårdavdelning', '2026-10-21', ['fall', 'infart'], 3],
];

const COMMENTS: Record<string, string[]> = {
  F9: [
    'Övningskommentar: gånghjälpmedlet stod utom räckhåll vid besöket.',
    'Övningskommentar: patienten visste hur larmknappen används.',
    'Övningskommentar: vårdplanen behöver uppdateras.',
  ],
  M9: [
    'Övningskommentar: tandborste saknades på rummet.',
    'Övningskommentar: patienten vill sköta munvården själv.',
  ],
  I7: [
    'Övningskommentar: märketiketter fanns inte på förrådsvagnen.',
    'Övningskommentar: genomgång av rutinen önskas på nästa arbetsplatsträff.',
  ],
  P4: ['Övningskommentar: datum står i löpande text men inte i tabellen.'],
  P7: ['Övningskommentar: förbandet byttes i samband med besöket.'],
};

const OTHER = ['Övningssvar: sugtablett mot muntorrhet.', 'Övningssvar: sköljning efter måltid.'];

// Alla övningspatienters id börjar så här. Riktiga patienter får aldrig ett sådant id, och id:t
// behålls vid export, import och omnumrering.
const DEMO_ID = 'ovning-';

export const isDemo = (patient: Pick<Patient, 'id'>): boolean => patient.id.startsWith(DEMO_ID);

export const countDemo = (patienter: Pick<Patient, 'id'>[]): number => patienter.filter(isDemo).length;

/** Ett förutsägbart tal 0–99 för patient nummer n och steg nummer i. */
const spread = (n: number, i: number) => (n * 37 + i * 53 + n * i * 11) % 100;

function answerFor({ question }: Step, n: number, i: number): Answer | undefined {
  const roll = spread(n, i);
  if (question.type === 'text') {
    const texts = COMMENTS[question.id] ?? [];
    return roll < 30 && texts.length > 0
      ? { kind: 'text', text: texts[(n + i) % texts.length] }
      : undefined;
  }
  if (roll >= 96) return { kind: 'skipped' };

  const { options } = question;
  if (question.type === 'single') {
    // Det första svaret är vanligast, så att följdfrågorna syns i tabellerna.
    const index = roll < 68 ? 0 : 1 + (roll % (options.length - 1));
    return { kind: 'choice', value: options[index].id };
  }
  const exclusive = options.find(o => o.exclusive);
  if (exclusive && roll < 70) return { kind: 'multi', values: [exclusive.id] };
  const values = options
    .filter((o, index) => !o.exclusive && spread(n + index, i + 2 * index) < 28)
    .map(o => o.id);
  if (values.length === 0) {
    return question.allowNone
      ? { kind: 'multi', values: [] }
      : { kind: 'multi', values: [options[1].id] };
  }
  return options.some(o => o.hasText && values.includes(o.id))
    ? { kind: 'multi', values, other: OTHER[n % OTHER.length] }
    : { kind: 'multi', values };
}

/** Besvarar stegen i ordning. limit ger en påbörjad patient. */
function answersFor(moduler: ModuleId[], n: number, limit: number): Answers {
  const svar: Answers = {};
  // Listan räknas om efter varje svar, eftersom svaret kan öppna följdfrågor.
  for (let i = 0, steps = visibleSteps(moduler, svar); i < Math.min(limit, steps.length); i++) {
    const answer = answerFor(steps[i], n, i);
    if (answer) svar[steps[i].key] = answer;
    steps = visibleSteps(moduler, svar);
  }
  return svar;
}

export function createDemoData(): AppData {
  const patienter: Patient[] = [];
  for (const [sjukhus, enhet, datum, moduler, antal] of GROUPS) {
    for (let k = 0; k < antal; k++) {
      const nummer = patienter.length + 1;
      const tid = `${datum}T08:${String(k * 5).padStart(2, '0')}:00.000Z`;
      patienter.push({
        sjukhus,
        enhet, datum, moduler: [...moduler],
        id: `${DEMO_ID}${nummer}`, nummer, status: 'sparad',
        svar: answersFor(moduler, nummer, Infinity),
        skapad: tid, andrad: tid,
      });
    }
  }
  const last = patienter[patienter.length - 1];
  patienter[patienter.length - 1] = {
    ...last, status: 'utkast', svar: answersFor(last.moduler, last.nummer, 4),
  };
  return { ...emptyData(), patienter, nastaNummer: patienter.length + 1 };
}
