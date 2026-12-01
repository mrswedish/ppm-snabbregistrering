import { describe, expect, test } from 'vitest';
import { QUESTIONS } from '../src/domain/catalog';
import {
  buildReport, comments, formatPercent, measurementDates, patientsPerHospital,
  demoCount,
} from '../src/domain/report';
import type { Answer, Answers, ModuleId, Patient, StepKey } from '../src/domain/types';

const c = (value: string): Answer => ({ kind: 'choice', value });
const m = (...values: string[]): Answer => ({ kind: 'multi', values });
const t = (text: string): Answer => ({ kind: 'text', text });
const skip: Answer = { kind: 'skipped' };

const SJUKHUS_C = 'Sjukhus C';
const SJUKHUS_B = 'Sjukhus B';
const KIR = 'Kirurgisk vårdavdelning';

let next = 1;
const patient = (svar: Answers, over: Partial<Patient> = {}): Patient => {
  const nummer = next++;
  return {
    id: `p${nummer}`, nummer, status: 'sparad',
    sjukhus: SJUKHUS_C, enhet: KIR, datum: '2026-11-26', moduler: ['fall'],
    svar, skapad: '2026-01-01T00:00:00.000Z', andrad: '2026-01-01T00:00:00.000Z', ...over,
  };
};
const many = (n: number, svar: Answers, over: Partial<Patient> = {}) =>
  Array.from({ length: n }, () => patient(svar, over));

const table = (patienter: Patient[], key: StepKey, module: ModuleId = 'fall') => {
  const found = buildReport(patienter, 'enhet', module).find(r => r.key === key);
  if (!found) throw new Error(`Tabell ${key} saknas`);
  return found;
};
const totals = (patienter: Patient[], key: StepKey, module: ModuleId = 'fall') =>
  table(patienter, key, module).rader.map(r => [r.label, r.total.antal, r.total.procent]);

describe('buildReport', () => {
  test('en rad per svarsval med antal och procent', () => {
    const p = [...many(129, { F1: c('ja') }), ...many(10, { F1: c('nej') })];
    expect(totals(p, 'F1')).toEqual([['Ja', 129, 92.8], ['Nej', 10, 7.2]]);
    expect(table(p, 'F1')).toMatchObject({
      module: 'fall', titel: QUESTIONS.F1.label, kolumner: [KIR],
      besvarade: [139], besvaradeTotal: 139, ejBesvarade: [0], ejBesvaradeTotal: 0,
    });
  });

  test('svarsval utan svar får en rad med 0', () => {
    expect(totals([patient({ F5: c('nej') })], 'F5')).toEqual([
      ['Ja, på aktuell avd', 0, 0], ['Ja, på annan avd eller akutmott', 0, 0], ['Nej', 1, 100],
    ]);
  });

  test('flerval räknar procent på besvarande patienter och har raden Inga', () => {
    const p = [
      patient({ F6: m('sockor', 'bottenlage') }), patient({ F6: m('sockor', 'bottenlage') }),
      patient({ F6: m('sockor') }), patient({ F6: m() }),
    ];
    const rows = totals(p, 'F6');
    expect(rows.map(r => r[0])).toEqual([...QUESTIONS.F6.options.map(o => o.label), 'Inga']);
    expect(rows[0]).toEqual(['Antihalksockor/skor', 3, 75]);
    expect(rows[1]).toEqual(['Säng i bottenläge', 2, 50]);
    expect(rows.at(-1)).toEqual(['Inga', 1, 25]);
    expect(table(p, 'F6').besvaradeTotal).toBe(4);
  });

  test('flerval utan allowNone saknar raden Inga', () => {
    const p = [patient({ I1: c('ja'), I4: m('ja') }, { moduler: ['infart'] })];
    expect(table(p, 'I4', 'infart').rader.map(r => r.label))
      .toEqual(QUESTIONS.I4.options.map(o => o.label));
  });

  test('utkast och patienter utan området räknas inte', () => {
    const p = [
      patient({ F1: c('ja') }),
      patient({ F1: c('nej') }, { status: 'utkast', enhet: 'Utkastenhet' }),
      patient({ F1: c('nej') }, { moduler: ['mun'], enhet: 'Munenhet' }),
    ];
    expect(table(p, 'F1')).toMatchObject({ besvaradeTotal: 1, ejBesvaradeTotal: 0, kolumner: [KIR] });
  });

  test('överhoppad eller obesvarad fråga hamnar i ejBesvarade, inte i basen', () => {
    const p = [patient({ F5: c('nej') }), patient({ F5: skip }), patient({})];
    expect(table(p, 'F5')).toMatchObject({ besvaradeTotal: 1, ejBesvaradeTotal: 2 });
    expect(table(p, 'F5').rader[2].total).toEqual({ antal: 1, procent: 100 });
  });

  test('patient som inte fick frågan räknas inte alls', () => {
    const p = [
      patient({ F1: c('ja'), F2: c('ja') }),
      // Kvarliggande svar på en dold fråga får inte räknas.
      patient({ F1: c('nej'), F2: c('nej') }),
    ];
    expect(table(p, 'F2')).toMatchObject({ besvaradeTotal: 1, ejBesvaradeTotal: 0 });
  });

  test('fråga som ingen fått ger ingen tabell', () => {
    const keys = buildReport([patient({ F1: c('nej') })], 'enhet', 'fall').map(r => r.key);
    expect(keys).toEqual(['F1', 'F5', 'F6', 'F7', 'F8']);
  });

  test('utan svar blir procenten null', () => {
    const result = table([patient({ F1: skip })], 'F1');
    expect(result.besvaradeTotal).toBe(0);
    for (const rad of result.rader) {
      expect(rad.total).toEqual({ antal: 0, procent: null });
      expect(rad.celler).toEqual([{ antal: 0, procent: null }]);
    }
  });

  test('utan patienter blir rapporten tom', () => {
    expect(buildReport([], 'enhet', 'fall')).toEqual([]);
  });

  test('kolumner per enhet, total över alla', () => {
    const p = [
      ...many(2, { F1: c('ja') }, { enhet: 'B-enhet' }),
      patient({ F1: c('nej') }, { enhet: 'A-enhet' }),
      patient({ F1: skip }, { enhet: 'A-enhet' }),
    ];
    const result = table(p, 'F1');
    expect(result.kolumner).toEqual(['A-enhet', 'B-enhet']);
    expect(result.besvarade).toEqual([1, 2]);
    expect(result.ejBesvarade).toEqual([1, 0]);
    expect(result.rader[0].celler).toEqual([{ antal: 0, procent: 0 }, { antal: 2, procent: 100 }]);
    expect(result.rader[0].total).toEqual({ antal: 2, procent: 66.7 });
  });

  test('kolumn vars enhet inte fått frågan har tom bas', () => {
    const p = [
      patient({ F1: c('ja'), F2: c('ja') }, { enhet: 'A-enhet' }),
      patient({ F1: c('nej') }, { enhet: 'B-enhet' }),
    ];
    const result = table(p, 'F2');
    expect(result.kolumner).toEqual(['A-enhet', 'B-enhet']);
    expect(result.rader[0].celler[1]).toEqual({ antal: 0, procent: null });
    expect(result.ejBesvarade).toEqual([0, 0]);
  });

  test('samma enhetsnamn på två sjukhus ger två kolumner', () => {
    const p = [
      patient({ F1: c('ja') }, { sjukhus: SJUKHUS_C, enhet: 'Avd 1' }),
      patient({ F1: c('nej') }, { sjukhus: SJUKHUS_B, enhet: 'Avd 1' }),
      patient({ F1: c('nej') }, { sjukhus: SJUKHUS_B, enhet: 'Avd 2' }),
    ];
    const result = table(p, 'F1');
    expect(result.kolumner).toEqual([`Avd 1 (${SJUKHUS_B})`, `Avd 1 (${SJUKHUS_C})`, 'Avd 2']);
    expect(result.besvarade).toEqual([1, 1, 1]);
  });

  test('gruppering på sjukhus slår ihop enheter', () => {
    const p = [
      patient({ F1: c('ja') }, { sjukhus: SJUKHUS_C, enhet: 'Avd 1' }),
      patient({ F1: c('ja') }, { sjukhus: SJUKHUS_C, enhet: 'Avd 2' }),
      patient({ F1: c('nej') }, { sjukhus: SJUKHUS_B, enhet: 'Avd 1' }),
    ];
    const [first] = buildReport(p, 'sjukhus', 'fall');
    expect(first.kolumner).toEqual([SJUKHUS_B, SJUKHUS_C]);
    expect(first.besvarade).toEqual([1, 2]);
  });

  test('PVK redovisas per nummer i flödesordning, utan fritext', () => {
    const p = [
      patient({ I5: c('ja'), I6: c('1'), 'PVK1.P5': c('ja') }, { moduler: ['infart'] }),
      patient(
        { I5: c('ja'), I6: c('2'), 'PVK1.P5': c('nej'), 'PVK1.P6': m(), 'PVK2.P5': c('borttagen') },
        { moduler: ['infart'] },
      ),
    ];
    const result = buildReport(p, 'enhet', 'infart');
    expect(result.map(r => r.key)).toEqual([
      'I1', 'I5', 'I6',
      'PVK1.P1', 'PVK1.P2', 'PVK1.P3', 'PVK1.P5', 'PVK1.P6',
      'PVK2.P1', 'PVK2.P2', 'PVK2.P3', 'PVK2.P5',
    ]);
    for (const r of result.filter(r => r.key.startsWith('PVK'))) {
      expect(r.titel.startsWith(r.key.slice(0, 4))).toBe(true);
      expect(r.titel.endsWith(QUESTIONS[r.key.slice(5) as 'P1'].label)).toBe(true);
    }
    expect(table(p, 'PVK1.P5', 'infart').besvaradeTotal).toBe(2);
    expect(table(p, 'PVK2.P5', 'infart').besvaradeTotal).toBe(1);
  });

  test('tre PVK och alla villkor ger alla tabeller i alla områden', () => {
    const ja = c('ja');
    const infart = buildReport(
      [patient({
        I1: ja, I5: ja, I6: c('3'),
        'PVK1.P5': c('nej'), 'PVK2.P5': c('nej'), 'PVK3.P5': c('nej'),
      }, { moduler: ['infart'] })],
      'enhet', 'infart',
    ).map(r => r.key);
    const pvk = [1, 2, 3].flatMap(n => ['P1', 'P2', 'P3', 'P5', 'P6'].map(id => `PVK${n}.${id}`));
    expect(infart).toEqual(['I1', 'I2', 'I3', 'I4', 'I5', 'I6', ...pvk]);

    const keys = (module: ModuleId, svar: Answers) =>
      buildReport([patient(svar, { moduler: [module] })], 'enhet', module).map(r => r.key);
    expect(keys('fall', { F1: ja, F2: ja, F3: ja }))
      .toEqual(['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8']);
    expect(keys('mun', { M1: ja, M2: ja, M3: ja }))
      .toEqual(['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8']);
  });
});

describe('patientsPerHospital', () => {
  test('antal och andel av sparade patienter med området', () => {
    const p = [
      ...many(2, {}, { sjukhus: SJUKHUS_C }),
      patient({}, { sjukhus: SJUKHUS_B }),
      patient({}, { sjukhus: SJUKHUS_B, status: 'utkast' }),
      patient({}, { sjukhus: SJUKHUS_B, moduler: ['mun'] }),
    ];
    expect(patientsPerHospital(p, 'fall')).toEqual([
      { sjukhus: SJUKHUS_B, antal: 1, procent: 33.3 },
      { sjukhus: SJUKHUS_C, antal: 2, procent: 66.7 },
    ]);
    expect(patientsPerHospital([], 'fall')).toEqual([]);
  });
});

describe('comments', () => {
  test('fritext per enhet för valt område, sorterat på patientnummer', () => {
    const p = [
      patient({ F9: t(' andra ') }, { nummer: 7 }),
      patient({ F9: t('första') }, { nummer: 3 }),
      patient({ F9: t('   ') }),
      patient({ F9: skip }),
      patient({ F9: t('utkast') }, { status: 'utkast' }),
      patient({ M9: t('munkommentar') }, { moduler: ['mun'] }),
    ];
    expect(comments(p, 'fall')).toEqual([{
      enhet: KIR,
      poster: [
        { nummer: 3, fraga: QUESTIONS.F9.label, text: 'första' },
        { nummer: 7, fraga: QUESTIONS.F9.label, text: 'andra' },
      ],
    }]);
  });

  test("M5:s Annat-text tas med", () => {
    const p = [patient(
      { M5: { kind: 'multi', values: ['annat'], other: 'tandtråd' }, M9: t('ok') },
      { nummer: 1, moduler: ['mun'] },
    )];
    expect(comments(p, 'mun')[0].poster).toEqual([
      { nummer: 1, fraga: `${QUESTIONS.M5.label} (Annat)`, text: 'tandtråd' },
      { nummer: 1, fraga: QUESTIONS.M9.label, text: 'ok' },
    ]);
  });

  test('PVK-kommentarer märks med nummer, dolda utelämnas', () => {
    const p = [patient(
      { I5: c('ja'), I6: c('1'), 'PVK1.P4': t('a'), 'PVK1.P7': t('b'), 'PVK2.P4': t('dold') },
      { nummer: 2, moduler: ['infart'] },
    )];
    expect(comments(p, 'infart')[0].poster).toEqual([
      { nummer: 2, fraga: `PVK1: ${QUESTIONS.P4.label}`, text: 'a' },
      { nummer: 2, fraga: `PVK1: ${QUESTIONS.P7.label}`, text: 'b' },
    ]);
  });

  test('samma enhetsnamn på två sjukhus hålls isär', () => {
    const p = [
      patient({ F9: t('x') }, { sjukhus: SJUKHUS_C, enhet: 'Avd 1' }),
      patient({ F9: t('y') }, { sjukhus: SJUKHUS_B, enhet: 'Avd 1' }),
    ];
    expect(comments(p, 'fall').map(g => g.enhet))
      .toEqual([`Avd 1 (${SJUKHUS_B})`, `Avd 1 (${SJUKHUS_C})`]);
  });
});

test('formatPercent', () => {
  expect(formatPercent(92.8)).toBe('92,8');
  expect(formatPercent(75)).toBe('75,0');
  expect(formatPercent(0)).toBe('0,0');
  expect(formatPercent(null)).toBe('–');
});

describe('measurementDates', () => {
  test('ett datum', () => {
    expect(measurementDates(many(2, {}), 'fall')).toBe('2026-11-26');
  });

  test('flera datum ger ett intervall', () => {
    const p = ['2026-09-17', '2026-09-15', '2026-09-16'].map(datum => patient({}, { datum }));
    expect(measurementDates(p, 'fall')).toBe('2026-09-15 – 2026-09-17');
  });

  test('bara patienter som räknas, och null utan sådana', () => {
    const p = [
      patient({}, { datum: '2026-01-01', status: 'utkast' }),
      patient({}, { datum: '2026-02-02', moduler: ['mun'] }),
    ];
    expect(measurementDates(p, 'fall')).toBeNull();
    expect(measurementDates(p, 'mun')).toBe('2026-02-02');
  });
});

describe('demoCount', () => {
  test('räknar bara övningspatienter som ingår i sammanställningen', () => {
    const p = [
      patient({}, { id: 'ovning-1' }),
      patient({}, { id: 'ovning-2', status: 'utkast' }),
      patient({}, { id: 'ovning-3', moduler: ['mun'] }),
      patient({}),
    ];
    expect(demoCount(p, 'fall')).toBe(1);
    expect(demoCount([patient({})], 'fall')).toBe(0);
  });
});
