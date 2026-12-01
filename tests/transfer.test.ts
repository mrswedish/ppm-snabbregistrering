import { afterEach, describe, expect, test, vi } from 'vitest';
import { setAnswer } from '../src/domain/flow';
import { addPatient, emptyData, parseAppData, upsertPatient } from '../src/domain/storage';
import { download, fileName, fromJson, mergeData, toCsv, toJson } from '../src/domain/transfer';
import type { Answer, AppData, Patient, Settings, StepKey } from '../src/domain/types';

const settings: Settings = {
  sjukhus: 'Sjukhus C', enhet: 'Kirurgisk vårdavdelning', datum: '2026-11-26',
  moduler: ['fall', 'mun', 'infart'],
};

const yes: Answer = { kind: 'choice', value: 'ja' };
const no: Answer = { kind: 'choice', value: 'nej' };

function patient(
  answers: [StepKey, Answer][] = [], over: Partial<Patient> = {},
): Patient {
  let p = addPatient(emptyData(), settings, 'a').patient;
  for (const [key, answer] of answers) p = setAnswer(p, key, answer);
  return { ...p, ...over };
}

/** Giltig data med de givna patienterna. */
function dataWith(...patienter: Patient[]): AppData {
  const nastaNummer = Math.max(0, ...patienter.map(p => p.nummer)) + 1;
  return { ...emptyData(), settings, patienter, nastaNummer };
}

const make = (id: string, nummer: number, andrad = '2026-11-26T10:00:00.000Z') =>
  patient([], { id, nummer, andrad });

const numbers = (data: AppData) => data.patienter.map(p => [p.id, p.nummer]);

/** Läser CSV där alla celler är citerade. */
function readCsv(csv: string): string[][] {
  const rows: string[][] = [[]];
  const cell = /"((?:[^"]|"")*)"(;|\r\n|$)/gy;
  const body = csv.slice(1);
  let end = 0;
  for (let m = cell.exec(body); m; m = cell.exec(body)) {
    rows[rows.length - 1].push(m[1].replace(/""/g, '"'));
    end = cell.lastIndex;
    if (m[2] === '\r\n') rows.push([]);
    if (m[2] === '') break;
  }
  expect(end).toBe(body.length);
  return rows;
}

/** Cellerna för en patient, efter rubrik. */
function cells(p: Patient): Record<string, string> {
  const [header, row] = readCsv(toCsv([p]));
  expect(row).toHaveLength(header.length);
  return Object.fromEntries(header.map((h, i) => [h, row[i]]));
}

const column = (record: Record<string, string>, prefix: string) =>
  Object.entries(record).filter(([h]) => h.startsWith(prefix));

describe('JSON', () => {
  const d = dataWith(
    patient([['F1', yes], ['F9', { kind: 'text', text: 'a;"b"\nc' }]]),
    make('b', 2),
  );

  test('export och import ger samma data', () => {
    const result = fromJson(toJson(d));
    expect(result).toEqual({ ok: true, data: d });
  });

  test('trunkerad JSON avvisas', () => {
    expect(fromJson(toJson(d).slice(0, -20))).toMatchObject({ ok: false });
    expect(fromJson('')).toMatchObject({ ok: false });
  });

  test('gamla appens format avvisas', () => {
    const old = {
      metadata: { schemaVersion: '1.0', matningstyp: 'PPM-VRI Kirurgi' }, observationer: [],
    };
    expect(fromJson(JSON.stringify(old))).toMatchObject({ ok: false });
  });
});

describe('sammanslagning', () => {
  test('samma data ger ingen förändring', () => {
    const d = dataWith(make('a', 1), make('b', 2));
    expect(mergeData(d, structuredClone(d))).toEqual({ data: d, added: 0, updated: 0, renumbered: [] });
  });

  test('nyare andrad ersätter men lokalt nummer behålls', () => {
    const local = dataWith(make('a', 1));
    const incoming = dataWith({ ...make('a', 7, '2026-11-26T11:00:00.000Z'), status: 'sparad' });
    const result = mergeData(local, incoming);
    expect(result).toMatchObject({ added: 0, updated: 1 });
    expect(result.data.patienter).toEqual([{ ...incoming.patienter[0], nummer: 1 }]);
    expect(parseAppData(result.data)).toMatchObject({ ok: true });
  });

  test('äldre andrad ignoreras', () => {
    const local = dataWith(make('a', 1));
    const incoming = dataWith({ ...make('a', 1, '2026-11-26T09:00:00.000Z'), status: 'sparad' });
    const result = mergeData(local, incoming);
    expect(result).toMatchObject({ added: 0, updated: 0 });
    expect(result.data.patienter).toEqual(local.patienter);
  });

  test('andrad jämförs som tidpunkt, inte som text', () => {
    const local = dataWith(make('a', 1, '2026-11-26T10:00:00.000Z'));
    const incoming = dataWith(make('a', 1, '2026-11-26T11:30:00.000+02:00'));
    expect(mergeData(local, incoming).updated).toBe(0);
  });

  test('två olika id med nummer 1 ger nummer 1 och 2', () => {
    const result = mergeData(dataWith(make('a', 1)), dataWith(make('b', 1)));
    expect(result).toMatchObject({ added: 1, updated: 0 });
    expect(numbers(result.data)).toEqual([['a', 1], ['b', 2]]);
    expect(result.data.nastaNummer).toBe(3);
    expect(result.renumbered).toEqual([{ id: 'b', from: 1, to: 2 }]);
  });

  test('renumbered tar bara med inlästa patienter som fick nytt nummer', () => {
    const local = dataWith(make('a', 1), make('b', 2));
    const incoming = dataWith(
      { ...make('a', 9, '2026-11-26T11:00:00.000Z'), status: 'sparad' }, make('c', 2), make('d', 4),
    );
    const result = mergeData(local, incoming);
    expect(result).toMatchObject({ added: 2, updated: 1 });
    // a uppdateras och behåller sitt lokala nummer, d hade ett ledigt nummer.
    expect(result.renumbered).toEqual([{ id: 'c', from: 2, to: 3 }]);
  });

  test('nytt nummer tar inte ett ledigt nummer som en senare inkommande patient har', () => {
    const result = mergeData(dataWith(make('a', 1)), dataWith(make('b', 1), make('c', 2)));
    expect(numbers(result.data)).toEqual([['a', 1], ['b', 3], ['c', 2]]);
    expect(parseAppData(result.data)).toMatchObject({ ok: true });
  });

  test('borttagna lokala nummer delas inte ut igen vid krock', () => {
    const local = { ...dataWith(make('a', 1)), nastaNummer: 5 };
    const result = mergeData(local, dataWith(make('b', 1)));
    expect(numbers(result.data)).toEqual([['a', 1], ['b', 5]]);
    expect(result.data.nastaNummer).toBe(6);
  });

  test.each([
    ['krockar med lokala', [make('a', 1), make('b', 2)], [make('c', 2), make('d', 1)]],
    ['krockar sinsemellan', [], [make('c', 1), make('d', 1), make('e', 1)]],
    ['krockar åt båda håll', [make('a', 1), make('b', 3)],
      [make('c', 1), make('d', 1), make('e', 4), make('f', 2), make('g', 3), make('h', 2)]],
  ])('resultatet godtas alltid av parseAppData: %s', (_name, local, incoming) => {
    // Inkommande byggs för hand: dubbla nummer klarar inte parseAppData.
    const result = mergeData(dataWith(...local), dataWith(...incoming));
    expect(result.added).toBe(incoming.length);
    expect(result.data.patienter).toHaveLength(local.length + incoming.length);
    expect(parseAppData(JSON.parse(toJson(result.data)))).toMatchObject({ ok: true });
    expect(result.data.patienter.slice(0, local.length)).toEqual(local);
  });

  test('lokala inställningar och senaste export behålls, ändringar räknas', () => {
    const local: AppData = {
      ...dataWith(make('a', 1)), settings: null,
      andringarSedanExport: 2, senasteExport: '2026-11-25T08:00:00.000Z',
    };
    const incoming = dataWith(make('a', 1, '2026-11-26T11:00:00.000Z'), make('b', 2));
    const { data } = mergeData(local, incoming);
    expect(data.settings).toBeNull();
    expect(data.senasteExport).toBe(local.senasteExport);
    expect(data.andringarSedanExport).toBe(4);
  });

  test('indata ändras inte', () => {
    const local = dataWith(make('a', 1));
    const incoming = dataWith(make('b', 1));
    const before = structuredClone([local, incoming]);
    mergeData(local, incoming);
    expect([local, incoming]).toEqual(before);
  });

  test('nastaNummer hamnar över alla nummer, även i en tidigare export', () => {
    const result = mergeData(emptyData(), upsertPatient(emptyData(), make('a', 9)));
    expect(numbers(result.data)).toEqual([['a', 9]]);
    expect(result.data.nastaNummer).toBe(10);
  });
});

describe('CSV', () => {
  test('BOM, semikolon, CRLF och citerade celler', () => {
    const csv = toCsv([patient(), make('b', 2)]);
    expect(csv.startsWith('﻿"Sjukhus";"Enhet";"Mätdatum";"Patient";"Status";"F1: ')).toBe(true);
    const rows = readCsv(csv);
    expect(rows).toHaveLength(3);
    expect(rows[1].slice(0, 5))
      .toEqual(['Sjukhus C', 'Kirurgisk vårdavdelning', '2026-11-26', '1', 'Utkast']);
    expect(cells({ ...patient(), status: 'sparad' }).Status).toBe('Sparad');
  });

  test('utan patienter ges bara rubrikraden', () => {
    expect(readCsv(toCsv([]))).toHaveLength(1);
  });

  test('rubriker för frågor, flervalssvar och PVK', () => {
    const [header] = readCsv(toCsv([]));
    expect(new Set(header).size).toBe(header.length);
    expect(header).toEqual(expect.arrayContaining([
      'F1: Är riskbedömning gjord enligt riktlinjer?',
      'F4: Antihalksockor/skor', 'F4: Inga', 'M5: Annat', 'M5: Inga', 'M5: Annat, text',
      'I4: Ja', 'I6: Antal PVK',
      'PVK1 P1: Finns datum för insättning i journaltabell?',
      'PVK2 P1: Finns datum för insättning i journaltabell?',
      'PVK3 P6: Inga', 'PVK3 P7: Kommentar efter inspektion',
    ]));
    expect(header).not.toContain('I4: Inga');
    // Samma ordning som i registreringen: PVK-blocken ligger mellan I6 och I7.
    const at = (prefix: string) => header.findIndex(h => h.startsWith(prefix));
    expect(at('I6: ')).toBeLessThan(at('PVK1 P1: '));
    expect(at('PVK3 P7: ')).toBeLessThan(at('I7: '));
  });

  test.each(['=1+1', '+46', '-1', '@SUM(A1)', '\t=1', '\r=1'])('formelskydd för %j', text => {
    const p = patient([['F9', { kind: 'text', text }]]);
    expect(toCsv([p])).toContain(`"'${text}"`);
  });

  test('formelskydd gäller också sjukhus, enhet, datum och M5-text', () => {
    const p = patient(
      [['M5', { kind: 'multi', values: ['annat'], other: '=2' }]],
      { sjukhus: '+sjukhus', enhet: '=HYPERLINK("x")', datum: '@datum' },
    );
    const c = cells(p);
    expect(c.Sjukhus).toBe("'+sjukhus");
    expect(c.Enhet).toBe('\'=HYPERLINK("x")');
    expect(c['Mätdatum']).toBe("'@datum");
    expect(c['M5: Annat, text']).toBe("'=2");
  });

  test('citattecken, semikolon och radbrytning håller cellen intakt', () => {
    const text = 'Sa "nej";\r\noch gick\nigen';
    const p = patient([['F9', { kind: 'text', text }]]);
    expect(cells(p)['F9: Övriga kommentarer och observationer, fall']).toBe(text);
    expect(toCsv([p])).toContain('"Sa ""nej"";\r\noch gick\nigen"');
  });

  test('ej visad fråga är tom, visad utan svar är Ej besvarad', () => {
    const c = cells(patient([['F1', no], ['F5', { kind: 'skipped' }]]));
    expect(c['F1: Är riskbedömning gjord enligt riktlinjer?']).toBe('Nej');
    expect(c['F2: Hade patienten någon risk?']).toBe('');
    expect(column(c, 'F4: ').every(([, v]) => v === '')).toBe(true);
    expect(column(c, 'F5: ')[0][1]).toBe('Ej besvarad');
    expect(column(c, 'F8: ')[0][1]).toBe('Ej besvarad');
    expect(column(c, 'F9: ')[0][1]).toBe('');
    expect(column(c, 'PVK').every(([, v]) => v === '')).toBe(true);
  });

  test('område som inte valts ger tomma celler', () => {
    const c = cells(patient([], { moduler: ['fall'] }));
    expect(column(c, 'M').filter(([h]) => /^M\d/.test(h)).every(([, v]) => v === '')).toBe(true);
    expect(column(c, 'F9: ')[0][1]).toBe('');
  });

  test('fritext utan text ger tom cell, även överhoppad', () => {
    expect(column(cells(patient([['F9', { kind: 'text', text: '  \n' }]])), 'F9: ')[0][1]).toBe('');
    expect(column(cells(patient([['F9', { kind: 'skipped' }]])), 'F9: ')[0][1]).toBe('');
    const pvk = cells(patient([['I5', yes], ['I6', { kind: 'choice', value: '1' }]]));
    expect(column(pvk, 'PVK1 P7: ')[0][1]).toBe('');
    expect(column(pvk, 'PVK1 P5: ')[0][1]).toBe('Ej besvarad');
  });

  test('visad men obesvarad flervalsfråga ger Ej besvarad i alla dess kolumner', () => {
    const c = cells(patient([['M5', { kind: 'skipped' }]]));
    const m5 = column(c, 'M5: ');
    expect(m5).toHaveLength(8); // sex svar, Inga och fritexten
    expect(m5.every(([, v]) => v === 'Ej besvarad')).toBe(true);
    expect(column(c, 'F6: ').every(([, v]) => v === 'Ej besvarad')).toBe(true);
  });

  test('flervalssvar ger Ja och Nej per kolumn', () => {
    const c = cells(patient([
      ['F6', { kind: 'multi', values: [] }],
      ['M5', { kind: 'multi', values: ['lappar', 'annat'], other: 'Munspray' }],
    ]));
    const f6 = column(c, 'F6: ');
    expect(c['F6: Inga']).toBe('Ja');
    expect(f6.filter(([h]) => h !== 'F6: Inga').every(([, v]) => v === 'Nej')).toBe(true);
    expect(c['M5: Smörja läppar']).toBe('Ja');
    expect(c['M5: Annat']).toBe('Ja');
    expect(c['M5: Skötsel av protes/proteser']).toBe('Nej');
    expect(c['M5: Inga']).toBe('Nej');
    expect(c['M5: Annat, text']).toBe('Munspray');
  });

  test('besvarad M5 utan Annat ger tom fritextcell', () => {
    const c = cells(patient([['M5', { kind: 'multi', values: ['lappar'] }]]));
    expect(c['M5: Annat, text']).toBe('');
  });

  test('PVK-svar hamnar i rätt block med svarstexten', () => {
    const c = cells(patient([
      ['I5', yes], ['I6', { kind: 'choice', value: '2' }],
      ['PVK2.P5', { kind: 'choice', value: 'borttagen' }],
    ]));
    const p5 = 'P5: Är PVK utan anmärkning utvändigt vid klinisk inspektion?';
    expect(c[`PVK1 ${p5}`]).toBe('Ej besvarad');
    expect(c[`PVK2 ${p5}`]).toBe('PVK borttagen');
    expect(c[`PVK3 ${p5}`]).toBe('');
  });
});

describe('filer', () => {
  afterEach(() => void vi.unstubAllGlobals());

  test('filnamn', () => {
    expect(fileName('json', '2026-11-26')).toBe('ppm-snabbregistrering-2026-11-26.json');
    expect(fileName('csv', '2026-11-26')).toBe('ppm-snabbregistrering-2026-11-26.csv');
  });

  test('nedladdning via tillfällig länk', async () => {
    const events: string[] = [];
    let blob: Blob | undefined;
    const link = { href: '', download: '', click: () => void events.push('click') };
    vi.stubGlobal('document', {
      createElement: () => link,
      body: {
        appendChild: () => void events.push('append'),
        removeChild: () => void events.push('remove'),
      },
    });
    vi.stubGlobal('URL', {
      createObjectURL: (value: Blob) => { blob = value; return 'blob:1'; },
      revokeObjectURL: (url: string) => void events.push(`revoke ${url}`),
    });

    download('innehåll', 'fil.csv', 'text/csv;charset=utf-8');

    expect(link).toMatchObject({ href: 'blob:1', download: 'fil.csv' });
    expect(events).toEqual(['append', 'click', 'remove', 'revoke blob:1']);
    expect(blob?.type).toBe('text/csv;charset=utf-8');
    expect(await blob?.text()).toBe('innehåll');
  });
});

describe('CSV och övningsdata', () => {
  test.each([
    ['ovning-1', 'sparad', 'Sparad (övningsdata)'],
    ['ovning-1', 'utkast', 'Påbörjad (övningsdata)'],
    ['riktig', 'sparad', 'Sparad'],
    ['riktig', 'utkast', 'Utkast'],
  ] as const)('%s med status %s skrivs som %s', (id, status, text) => {
    expect(cells(patient([], { id, status })).Status).toBe(text);
  });
});
