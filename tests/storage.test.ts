import { afterEach, describe, expect, test, vi } from 'vitest';
import { setAnswer, setModules } from '../src/domain/flow';
import {
  STORAGE_KEY, addPatient, emptyData, loadData, parseAppData, removePatient, saveData, upsertPatient,
} from '../src/domain/storage';
import type { AppData, Settings } from '../src/domain/types';

const settings: Settings = {
  sjukhus: 'Sjukhus C', enhet: 'Kirurgisk vårdavdelning', datum: '2026-11-26',
  moduler: ['fall', 'mun', 'infart'],
};

const fakeStorage = (initial: Record<string, string> = {}) => {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
};

/** Två patienter: en sparad och ett påbörjat utkast, med alla svarstyper. */
function sample(): AppData {
  const first = addPatient({ ...emptyData(), settings }, settings, 'a');
  let saved = first.patient;
  saved = setAnswer(saved, 'F1', { kind: 'choice', value: 'ja' });
  saved = setAnswer(saved, 'F2', { kind: 'choice', value: 'ja' });
  saved = setAnswer(saved, 'F3', { kind: 'choice', value: 'ja' });
  saved = setAnswer(saved, 'F4', { kind: 'multi', values: [] });
  saved = setAnswer(saved, 'F5', { kind: 'skipped' });
  saved = setAnswer(saved, 'F9', { kind: 'text', text: 'Sänggrindar\n"uppe"' });
  saved = setAnswer(saved, 'M5', { kind: 'multi', values: ['lappar', 'annat'], other: 'Munspray' });
  saved = setAnswer(saved, 'I1', { kind: 'choice', value: 'ja' });
  saved = setAnswer(saved, 'I4', { kind: 'multi', values: ['ja'] });
  saved = setAnswer(saved, 'I5', { kind: 'choice', value: 'ja' });
  saved = setAnswer(saved, 'I6', { kind: 'choice', value: '2' });
  saved = setAnswer(saved, 'PVK2.P5', { kind: 'choice', value: 'nej' });
  saved = setAnswer(saved, 'PVK2.P6', { kind: 'multi', values: ['fixering', 'markning'] });
  const second = addPatient(upsertPatient(first.data, { ...saved, status: 'sparad' }), settings, 'b');
  const draft = setAnswer(second.patient, 'M1', { kind: 'choice', value: 'nej' });
  return upsertPatient(second.data, draft);
}

test('lagringsnyckeln', () => {
  expect(STORAGE_KEY).toBe('ppm_snabbregistrering_v1');
});

test('tom data', () => {
  expect(emptyData()).toEqual({
    schema: 'ppm-snabb/1', settings: null, patienter: [],
    nastaNummer: 1, andringarSedanExport: 0, senasteExport: null,
  });
});

describe('loadData och saveData', () => {
  test('tom lagring ger tom data', () => {
    expect(loadData(fakeStorage())).toEqual({ ok: true, data: emptyData() });
  });

  test('bara den nya nyckeln läses och skrivs', () => {
    const getItem = vi.fn(() => null);
    const setItem = vi.fn();
    loadData({ getItem });
    saveData({ setItem }, emptyData());
    expect(getItem.mock.calls).toEqual([[STORAGE_KEY]]);
    expect(setItem.mock.calls).toEqual([[STORAGE_KEY, JSON.stringify(emptyData())]]);
  });

  test('rundtur ger samma data, även för ett utkast', () => {
    const storage = fakeStorage();
    const data = sample();
    expect(data.patienter.map(p => p.status)).toEqual(['sparad', 'utkast']);
    expect(saveData(storage, data)).toBe(true);
    expect(loadData(storage)).toEqual({ ok: true, data });
  });

  test.each([
    ['trasig JSON', '{trasig'],
    ['gamla appens format', '{"metadata":{},"observationer":[]}'],
    ['tom sträng', ''],
    ['null', 'null'],
    ['lista', '[]'],
  ])('%s avvisas och råinnehållet är oförändrat', (_name, raw) => {
    const result = loadData(fakeStorage({ [STORAGE_KEY]: raw }));
    expect(result).toEqual({ ok: false, raw, error: expect.any(String) });
  });

  test.each([
    ['okänd StepKey', { F10: { kind: 'choice', value: 'ja' } }],
    ['okänd svarskod', { F1: { kind: 'choice', value: 'kanske' } }],
  ])('patient med %s avvisas och råinnehållet är oförändrat', (_name, svar) => {
    const data = sample();
    const raw = JSON.stringify({
      ...data, patienter: [data.patienter[0], { ...data.patienter[1], svar }],
    }, null, 3);
    const storage = fakeStorage({ [STORAGE_KEY]: raw });
    expect(loadData(storage)).toEqual({ ok: false, raw, error: expect.any(String) });
    expect(storage.getItem(STORAGE_KEY)).toBe(raw);
  });

  test('lagring som inte går att läsa ger fel i stället för tom data', () => {
    const storage = { getItem: () => { throw new Error('SecurityError'); } };
    expect(loadData(storage)).toEqual({ ok: false, raw: '', error: expect.any(String) });
  });

  test('saveData ger false när setItem kastar', () => {
    const storage = { setItem: () => { throw new Error('QuotaExceededError'); } };
    expect(saveData(storage, emptyData())).toBe(false);
  });
});

describe('patienter', () => {
  afterEach(() => vi.unstubAllGlobals());

  test('ny patient är ett tomt utkast med egna inställningar', () => {
    const { data, patient } = addPatient(emptyData(), settings, 'x');
    expect(patient).toEqual({
      ...settings, id: 'x', nummer: 1, status: 'utkast', svar: {},
      skapad: expect.any(String), andrad: patient.skapad,
    });
    expect(patient.moduler).not.toBe(settings.moduler);
    expect(data.patienter).toEqual([patient]);
    expect(data.nastaNummer).toBe(2);
  });

  test('bara inställningsfälten kopieras', () => {
    const first = addPatient(emptyData(), settings, 'a');
    const mall = setAnswer(first.patient, 'F1', { kind: 'choice', value: 'nej' });
    const { data, patient } = addPatient(first.data, mall, 'b');
    expect(patient).toMatchObject({ id: 'b', nummer: 2, svar: {} });
    expect(parseAppData(data).ok).toBe(true);
  });

  test('nummer återanvänds inte', () => {
    const one = addPatient(emptyData(), settings, 'a');
    const two = addPatient(one.data, settings, 'b');
    const three = addPatient(removePatient(two.data, 'b'), settings, 'c');
    expect(three.patient.nummer).toBe(3);
    expect(three.data.patienter.map(p => p.nummer)).toEqual([1, 3]);
  });

  test.each([
    ['med randomUUID', globalThis.crypto],
    ['utan randomUUID', {}],
    ['utan crypto', undefined],
  ])('id är unikt %s', (_name, crypto) => {
    vi.stubGlobal('crypto', crypto);
    const one = addPatient(emptyData(), settings);
    const two = addPatient(one.data, settings);
    expect(one.patient.id).not.toBe('');
    expect(two.patient.id).not.toBe(one.patient.id);
  });

  test('upsertPatient ersätter på id och räknar ändringen', () => {
    const { data, patient } = addPatient(emptyData(), settings, 'a');
    const next = upsertPatient(data, { ...patient, status: 'sparad' });
    expect(next.patienter).toEqual([{ ...patient, status: 'sparad' }]);
    expect(next.andringarSedanExport).toBe(1);
    expect(next.nastaNummer).toBe(2);
    expect(data.patienter[0].status).toBe('utkast');
    expect(data.andringarSedanExport).toBe(0);
  });

  test('upsertPatient lägger till en patient som saknas', () => {
    const { patient } = addPatient({ ...emptyData(), nastaNummer: 5 }, settings, 'a');
    const next = upsertPatient(emptyData(), patient);
    expect(next.patienter).toEqual([patient]);
    expect(next.nastaNummer).toBe(6);
    expect(parseAppData(next).ok).toBe(true);
  });

  test('upsertPatient ger aldrig två patienter samma nummer', () => {
    const old = addPatient(emptyData(), settings, 'gammal').patient;
    const fresh = addPatient(emptyData(), settings, 'ny').data;
    const next = upsertPatient(fresh, old);
    expect(next.patienter.map(p => p.nummer)).toEqual([1, 2]);
    expect(next.nastaNummer).toBe(3);
    expect(parseAppData(next).ok).toBe(true);
  });

  /** En gammal vy har kvar nummer 1, som en annan patient har fått efter en rensning. */
  const staleView = () => {
    const stale = addPatient(emptyData(), settings, 'gammal').patient;
    const fresh = addPatient(emptyData(), settings, 'ny').data;
    return { stale, once: upsertPatient(fresh, stale) };
  };

  test('samma gamla vy sparad två gånger behåller det lagrade numret', () => {
    const { stale, once } = staleView();
    const twice = upsertPatient(once, stale);
    expect(twice.patienter.map(p => p.nummer)).toEqual([1, 2]);
    expect(twice.nastaNummer).toBe(3);
    expect(parseAppData(twice).ok).toBe(true);
  });

  test('numret flyttar inte tillbaka när den andra patienten tagits bort', () => {
    const { stale, once } = staleView();
    const next = upsertPatient(removePatient(once, 'ny'), stale);
    expect(next.patienter.map(p => [p.id, p.nummer])).toEqual([['gammal', 2]]);
    expect(next.nastaNummer).toBe(3);
    expect(parseAppData(next).ok).toBe(true);
  });

  test('removePatient tar bara bort angiven patient och begränsar ändringsräknaren', () => {
    const data = sample();
    const next = removePatient(data, 'a');
    expect(next.patienter).toEqual([data.patienter[1]]);
    expect(next.nastaNummer).toBe(data.nastaNummer);
    expect(next.andringarSedanExport).toBe(1);
    expect(data.patienter).toHaveLength(2);
    expect(removePatient(next, 'b').andringarSedanExport).toBe(0);
    expect(removePatient(data, 'finns-inte')).toBe(data);
  });
});

describe('parseAppData', () => {
  // Muterar en kopia av giltig data. Obegränsad typ, eftersom testerna bygger ogiltig data.
  const broken = (mutate: (d: any) => void) => {
    const copy = JSON.parse(JSON.stringify(sample()));
    mutate(copy);
    return parseAppData(copy);
  };
  const withSvar = (svar: unknown) => broken(d => { d.patienter[0].svar = svar; });
  const c = (value: string) => ({ kind: 'choice', value });
  const m = (...values: string[]) => ({ kind: 'multi', values });
  const infart = { I1: c('ja'), I5: c('ja'), I6: c('1') };

  test.each<[string, unknown]>([
    ['tomma svar', {}],
    ['följdfråga obesvarad, senare besvarad', { F8: c('kan_inte') }],
    ['Inga på F6', { F6: m() }],
    ['Inga på M5', { M5: m() }],
    ['Inga på P6', { ...infart, 'PVK1.P5': c('nej'), 'PVK1.P6': m() }],
    ['flera anmärkningar på I4', { I1: c('ja'), I4: m('fixering', 'datum') }],
    ['överhoppad flervalsfråga', { I1: c('ja'), I4: { kind: 'skipped' } }],
    ['Annat utan text', { M5: m('annat') }],
    ['tom fritext', { F9: { kind: 'text', text: '' } }],
    ['Annat med tom text', { M5: { ...m('annat'), other: '' } }],
    ['överhoppad föräldrafråga', { F1: { kind: 'skipped' } }],
  ])('godtar %s', (_name, svar) => {
    expect(withSvar(svar).ok).toBe(true);
  });

  test('godtar data utan inställningar, med senaste export och med mätmånad (ÅÅÅÅ-MM)', () => {
    expect(broken(d => {
      d.settings = null;
      d.senasteExport = '2026-11-26T10:00:00.000Z';
      d.patienter[0].datum = '2026-11';
    }).ok).toBe(true);
  });

  test.each<[string, unknown]>([
    ['svar som inte är ett objekt', []],
    ['svar som är null', null],
    ['ett svar som är null', { F5: null }],
    ['nyckeln constructor', { constructor: { kind: 'skipped' } }],
    ['okänd svarstyp', { F5: { kind: 'bool', value: true } }],
    ['överhoppad okänd fråga', { F10: { kind: 'skipped' } }],
    ['flerval på enkelval', { F5: m('nej') }],
    ['enkelval på flerval', { F6: c('sockor') }],
    ['text på enkelval', { F5: { kind: 'text', text: 'nej' } }],
    ['enkelval på fritext', { F9: c('ja') }],
    ['kod från en annan fråga', { F5: c('ja') }],
    ['okänd flervalskod', { F6: m('sockor', 'lappar') }],
    ['samma kod två gånger', { F6: m('sockor', 'sockor') }],
    ['koder som inte är en lista', { F6: { kind: 'multi', values: 'sockor' } }],
    ['kod som inte är text', { I6: { kind: 'choice', value: 1 }, I5: c('ja') }],
    ['fritext som inte är text', { F9: { kind: 'text', text: 7 } }],
    ['Ja tillsammans med anmärkning på I4', { I1: c('ja'), I4: m('ja', 'fixering') }],
    ['Inga på I4', { I1: c('ja'), I4: m() }],
    ['Annat-text utan att Annat är valt', { M5: { ...m('lappar'), other: 'x' } }],
    ['Annat-text som inte är text', { M5: { ...m('annat'), other: 1 } }],
    ['svar på dold följdfråga', { F1: c('nej'), F2: c('ja') }],
    ['svar på fler PVK än angivet', { ...infart, 'PVK2.P1': c('ja') }],
    ['svar på område som inte finns', { 'PVK4.P1': c('ja'), ...infart }],
    ['okänt fält i ett svar', { F5: { ...c('nej'), namn: 'x' } }],
  ])('avvisar %s', (_name, svar) => {
    expect(withSvar(svar)).toEqual({ ok: false, error: expect.any(String) });
  });

  test('avvisar svar på ett område som patienten inte har', () => {
    const patient = setModules(sample().patienter[1], ['fall']);
    const data = { ...sample(), patienter: [{ ...patient, svar: { M1: c('nej') } }] };
    expect(parseAppData(data).ok).toBe(false);
  });

  test.each<[string, (d: any) => void]>([
    ['fel schema', d => { d.schema = 'ppm-snabb/2'; }],
    ['okänt fält överst', d => { d.extra = 1; }],
    ['saknade inställningar', d => { delete d.settings; }],
    ['inställningar utan område', d => { d.settings.moduler = []; }],
    ['inställningar med fel typ', d => { d.settings.datum = 20261126; }],
    ['patienter som inte är en lista', d => { d.patienter = {}; }],
    ['patient som är null', d => { d.patienter[0] = null; }],
    ['okänt patientfält', d => { d.patienter[0].namn = 'x'; }],
    ['tomt id', d => { d.patienter[0].id = ''; }],
    ['samma id två gånger', d => { d.patienter[1].id = d.patienter[0].id; }],
    ['samma nummer två gånger', d => { d.patienter[1].nummer = d.patienter[0].nummer; }],
    ['nummer noll', d => { d.patienter[0].nummer = 0; }],
    ['nummer med decimal', d => { d.patienter[0].nummer = 1.5; }],
    ['okänd status', d => { d.patienter[0].status = 'klar'; }],
    ['saknat sjukhus', d => { delete d.patienter[0].sjukhus; }],
    ['tomt sjukhus', d => { d.patienter[0].sjukhus = '  '; }],
    ['tom enhet', d => { d.patienter[0].enhet = ''; }],
    ['ogiltigt mätdatum', d => { d.patienter[0].datum = 'igår'; }],
    ['okänt område', d => { d.patienter[0].moduler.push('vri'); }],
    ['dubblerat område', d => { d.patienter[0].moduler.push('fall'); }],
    ['ogiltig skapad', d => { d.patienter[0].skapad = 'igår'; }],
    ['ogiltig andrad', d => { d.patienter[0].andrad = 5; }],
    ['nastaNummer som redan är använt', d => { d.nastaNummer = 2; }],
    ['nastaNummer som text', d => { d.nastaNummer = '3'; }],
    ['negativt antal ändringar', d => { d.andringarSedanExport = -1; }],
    ['senasteExport med fel typ', d => { d.senasteExport = 0; }],
  ])('avvisar %s', (_name, mutate) => {
    expect(broken(mutate)).toEqual({ ok: false, error: expect.any(String) });
  });
});
