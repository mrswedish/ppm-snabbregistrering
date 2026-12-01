import { describe, expect, test } from 'vitest';
import { answerEdit, lostFollowUps, moduleEdit, patientChange, saveEdit } from '../src/domain/edits';
import { addPatient, emptyData, parseAppData } from '../src/domain/storage';
import { createStore } from '../src/domain/store';
import type { Answer, AppData, ModuleId, Settings } from '../src/domain/types';

const T0 = '2026-11-26T08:00:00.000Z';
const T1 = '2026-11-26T09:00:00.000Z';

const settings = (moduler: ModuleId[] = ['fall']): Settings => ({
  sjukhus: 'Sjukhus C', enhet: 'Kirurgisk vårdavdelning', datum: '2026-11-26', moduler,
});

function dataWith(moduler: ModuleId[] = ['fall']): AppData {
  const { data } = addPatient(emptyData(), settings(moduler), 'p1');
  return { ...data, patienter: data.patienter.map(p => ({ ...p, skapad: T0, andrad: T0 })) };
}

const c = (value: string): Answer => ({ kind: 'choice', value });
const patient = (data: AppData) => data.patienter.find(p => p.id === 'p1')!;

/** Allt som sparas ska gå att läsa in igen. */
function expectLoadable(data: AppData) {
  expect(parseAppData(JSON.parse(JSON.stringify(data)))).toMatchObject({ ok: true });
}

describe('answerEdit', () => {
  test('sparar svaret, uppdaterar andrad och räknar ändringen', () => {
    const before = dataWith();
    const after = patientChange('p1', answerEdit('F1', c('ja'), T1))(before);
    expect(patient(after).svar.F1).toEqual(c('ja'));
    expect(patient(after).andrad).toBe(T1);
    expect(after.andringarSedanExport).toBe(before.andringarSedanExport + 1);
    expectLoadable(after);
  });

  test('saknas patienten lämnas datan orörd', () => {
    const before = dataWith();
    expect(patientChange('borta', answerEdit('F1', c('ja'), T1))(before)).toBe(before);
  });

  test('en fråga som inte längre visas besvaras inte', () => {
    const before = patientChange('p1', answerEdit('F1', c('nej'), T1))(dataWith());
    expect(patientChange('p1', answerEdit('F2', c('ja'), T1))(before)).toBe(before);
  });

  test('en fråga i ett område som slagits av besvaras inte', () => {
    const before = dataWith(['fall']);
    expect(patientChange('p1', answerEdit('M1', c('ja'), T1))(before)).toBe(before);
  });

  test('samma svar igen ändrar ingenting', () => {
    const before = patientChange('p1', answerEdit('F1', c('ja'), T1))(dataWith());
    expect(patientChange('p1', answerEdit('F1', c('ja'), T1))(before)).toBe(before);
  });

  test('ger samma resultat när ändringen körs om', () => {
    const change = patientChange('p1', answerEdit('F1', c('ja'), T1));
    const base = dataWith();
    expect(change(base)).toEqual(change(base));
  });

  test('andrad blir nyare än den lagrade även om ändringen skapades tidigare', () => {
    const newer = patientChange('p1', answerEdit('F1', c('ja'), T1))(dataWith());
    const after = patientChange('p1', answerEdit('F5', c('nej'), T0))(newer);
    expect(Date.parse(patient(after).andrad)).toBeGreaterThan(Date.parse(T1));
  });

  test('ändrat svar rensar följdfrågor', () => {
    let data = dataWith();
    for (const [key, value] of [['F1', 'ja'], ['F2', 'ja']] as const) {
      data = patientChange('p1', answerEdit(key, c(value), T1))(data);
    }
    data = patientChange('p1', answerEdit('F1', c('nej'), T1))(data);
    expect(patient(data).svar.F2).toBeUndefined();
    expectLoadable(data);
  });

  test('ett svarsval som inte finns sparas inte', () => {
    const before = dataWith();
    expect(patientChange('p1', answerEdit('F1', c('kanske'), T1))(before)).toBe(before);
    expect(patientChange('p1', answerEdit('F1', { kind: 'text', text: 'x' }, T1))(before)).toBe(before);
  });

  test('överhoppad fråga sparas och går att läsa in', () => {
    const after = patientChange('p1', answerEdit('F1', { kind: 'skipped' }, T1))(dataWith());
    expect(patient(after).svar.F1).toEqual({ kind: 'skipped' });
    expectLoadable(after);
  });
});

describe('flerval', () => {
  const infart = () => patientChange('p1', answerEdit('I1', c('ja'), T1))(dataWith(['infart']));

  test('I4 får inte sparas utan val, den har inget "Inga"', () => {
    const before = infart();
    const after = patientChange('p1', answerEdit('I4', { kind: 'multi', values: [] }, T1))(before);
    expect(after).toBe(before);
  });

  test('I4 Ja utesluter anmärkningarna', () => {
    const before = infart();
    const both = answerEdit('I4', { kind: 'multi', values: ['ja', 'fixering'] }, T1);
    expect(patientChange('p1', both)(before)).toBe(before);
    const ja = patientChange('p1', answerEdit('I4', { kind: 'multi', values: ['ja'] }, T1))(before);
    expect(patient(ja).svar.I4).toEqual({ kind: 'multi', values: ['ja'] });
    expectLoadable(ja);
  });

  test('"Inga" sparas som tom lista där det finns', () => {
    const after = patientChange('p1', answerEdit('F6', { kind: 'multi', values: [] }, T1))(dataWith());
    expect(patient(after).svar.F6).toEqual({ kind: 'multi', values: [] });
    expectLoadable(after);
  });

  test('dubbletter tas bort', () => {
    const edit = answerEdit('F6', { kind: 'multi', values: ['sockor', 'sockor'] }, T1);
    const after = patientChange('p1', edit)(dataWith());
    expect(patient(after).svar.F6).toEqual({ kind: 'multi', values: ['sockor'] });
  });

  test('M5 utan Annat sparar ingen annat-text', () => {
    const edit = answerEdit('M5', { kind: 'multi', values: ['lappar'], other: 'kvar' }, T1);
    const after = patientChange('p1', edit)(dataWith(['mun']));
    expect(patient(after).svar.M5).toEqual({ kind: 'multi', values: ['lappar'] });
    expectLoadable(after);
  });

  test('M5 med Annat sparar texten', () => {
    const edit = answerEdit('M5', { kind: 'multi', values: ['annat'], other: 'Tandtråd' }, T1);
    const after = patientChange('p1', edit)(dataWith(['mun']));
    expect(patient(after).svar.M5).toEqual({ kind: 'multi', values: ['annat'], other: 'Tandtråd' });
    expectLoadable(after);
  });

  test('tom annat-text sparas inte som text', () => {
    const edit = answerEdit('M5', { kind: 'multi', values: ['annat'], other: '  ' }, T1);
    const after = patientChange('p1', edit)(dataWith(['mun']));
    expect(patient(after).svar.M5).toEqual({ kind: 'multi', values: ['annat'] });
  });
});

describe('personnummer sparas aldrig', () => {
  test('i fritext', () => {
    const before = dataWith();
    const edit = answerEdit('F9', { kind: 'text', text: 'Pat 19121212-1212' }, T1);
    expect(patientChange('p1', edit)(before)).toBe(before);
  });

  test('i annat-texten', () => {
    const before = dataWith(['mun']);
    const edit = answerEdit('M5', { kind: 'multi', values: ['annat'], other: '191212121212' }, T1);
    expect(patientChange('p1', edit)(before)).toBe(before);
  });

  test('tom fritext sparas', () => {
    const after = patientChange('p1', answerEdit('F9', { kind: 'text', text: '' }, T1))(dataWith());
    expect(patient(after).svar.F9).toEqual({ kind: 'text', text: '' });
    expectLoadable(after);
  });
});

describe('moduleEdit', () => {
  test('ett område som slås av tar bort sina svar', () => {
    let data = dataWith(['fall', 'mun']);
    data = patientChange('p1', answerEdit('M1', c('ja'), T1))(data);
    data = patientChange('p1', moduleEdit('mun', false, T1))(data);
    expect(patient(data).moduler).toEqual(['fall']);
    expect(patient(data).svar.M1).toBeUndefined();
    expectLoadable(data);
  });

  test('det sista området kan inte slås av', () => {
    const before = dataWith(['fall']);
    expect(patientChange('p1', moduleEdit('fall', false, T1))(before)).toBe(before);
  });

  test('ett område läggs till i fast ordning', () => {
    const after = patientChange('p1', moduleEdit('fall', true, T1))(dataWith(['infart']));
    expect(patient(after).moduler).toEqual(['fall', 'infart']);
    expect(patient(after).andrad).toBe(T1);
  });

  test('ett område som redan är valt ändrar ingenting', () => {
    const before = dataWith(['fall']);
    expect(patientChange('p1', moduleEdit('fall', true, T1))(before)).toBe(before);
  });
});

describe('saveEdit', () => {
  test('sätter status sparad och uppdaterar andrad', () => {
    const after = patientChange('p1', saveEdit(T1))(dataWith());
    expect(patient(after)).toMatchObject({ status: 'sparad', andrad: T1 });
    expectLoadable(after);
  });

  test('en sparad patient som ändras förblir sparad', () => {
    let data = patientChange('p1', saveEdit(T1))(dataWith());
    data = patientChange('p1', answerEdit('F1', c('nej'), T1))(data);
    expect(patient(data).status).toBe('sparad');
  });

  test('redan sparad ändrar ingenting', () => {
    const before = patientChange('p1', saveEdit(T1))(dataWith());
    expect(patientChange('p1', saveEdit(T1))(before)).toBe(before);
  });
});

describe('i butiken', () => {
  test('en köad ändring körs om på nyare data och lämnar ett avslaget område orört', () => {
    const items = new Map<string, string>();
    let full = false;
    const storage = {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (full) throw new Error('QuotaExceededError');
        items.set(k, v);
      },
    };
    const store = createStore(storage);
    store.apply(data => addPatient({ ...data, settings: settings(['fall', 'mun']) },
      settings(['fall', 'mun']), 'p1').data);
    full = true;
    const queued = store.apply(patientChange('p1', answerEdit('M1', c('ja'), T1)));
    expect(queued).toMatchObject({ ok: true, unsaved: true });

    // En annan flik slår av munområdet.
    full = false;
    const other = createStore(storage);
    other.apply(patientChange('p1', moduleEdit('mun', false, T1)));

    const state = store.refresh();
    if ('error' in state) throw new Error(state.error);
    expect(patient(state.data).moduler).toEqual(['fall']);
    expect(patient(state.data).svar.M1).toBeUndefined();
    expectLoadable(state.data);
  });
});

describe('lostFollowUps', () => {
  const skipped: Answer = { kind: 'skipped' };
  const answered = (moduler: ModuleId[], answers: [string, Answer][]) => {
    let data = dataWith(moduler);
    for (const [key, a] of answers) data = patientChange('p1', answerEdit(key as never, a, T1))(data);
    return patient(data);
  };

  test('räknar besvarade följdfrågor som skulle tas bort', () => {
    const p = answered(['infart'], [
      ['I5', c('ja')], ['I6', c('2')], ['PVK1.P1', c('ja')], ['PVK2.P5', c('nej')],
      ['PVK2.P6', { kind: 'multi', values: [] }], ['I7', { kind: 'text', text: 'ok' }],
    ]);
    // I6, PVK1.P1, PVK2.P5 och PVK2.P6 försvinner. I7 ligger kvar.
    expect(lostFollowUps(p, 'I5', skipped)).toBe(4);
    expect(lostFollowUps(p, 'I6', skipped)).toBe(3);
    expect(lostFollowUps(p, 'I6', c('1'))).toBe(2);
  });

  test('överhoppade och tomma svar räknas inte', () => {
    const p = answered(['fall'], [
      ['F1', c('ja')], ['F2', c('ja')], ['F3', skipped], ['F9', { kind: 'text', text: '' }],
    ]);
    expect(lostFollowUps(p, 'F2', skipped)).toBe(0);
    expect(lostFollowUps(p, 'F1', skipped)).toBe(1);
  });

  test('ger 0 när svaret inte kan sparas eller inget försvinner', () => {
    const p = answered(['fall'], [['F1', c('ja')]]);
    expect(lostFollowUps(p, 'F1', c('finns-inte'))).toBe(0);
    expect(lostFollowUps(p, 'F9', skipped)).toBe(0);
  });
});
