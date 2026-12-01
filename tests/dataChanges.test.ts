import { describe, expect, test } from 'vitest';
import {
  clearChange, exportedChange, mergeChange, removeDemoChange, replaceChange,
} from '../src/domain/dataChanges';
import { createDemoData } from '../src/domain/demo';
import { addPatient, emptyData, parseAppData, upsertPatient } from '../src/domain/storage';
import type { AppData, Patient, Settings } from '../src/domain/types';

const settings: Settings = {
  sjukhus: 'Sjukhus C', enhet: 'Kirurgisk vårdavdelning', datum: '2026-11-26',
  moduler: ['fall'],
};
const AT = '2026-11-26T12:00:00.000Z';

const withPatients = (...ids: string[]): AppData =>
  ids.reduce<AppData>(
    (data, id) => addPatient(data, settings, id).data, { ...emptyData(), settings },
  );

const edit = (data: AppData, id: string): AppData => {
  const patient = data.patienter.find(p => p.id === id)!;
  const andrad = new Date(Date.parse(patient.andrad) + 1000).toISOString();
  return upsertPatient(data, { ...patient, status: 'sparad', andrad });
};

const ids = (data: AppData) => data.patienter.map(p => p.id);
const loadable = (data: AppData) => expect(parseAppData(JSON.parse(JSON.stringify(data)))).toMatchObject({ ok: true });

describe('exportedChange', () => {
  test('nollställer räknaren när allt kom med', () => {
    const data = edit(withPatients('a', 'b'), 'a');
    const next = exportedChange(data, AT)(data);
    expect(next).toMatchObject({ andringarSedanExport: 0, senasteExport: AT });
    expect(next.patienter).toBe(data.patienter);
    loadable(next);
  });

  test('det som har ändrats efter exporten räknas fortfarande', () => {
    const exported = edit(withPatients('a', 'b'), 'a');
    const later = edit(exported, 'b');
    expect(exportedChange(exported, AT)(later)).toMatchObject({ andringarSedanExport: 1, senasteExport: AT });
  });

  test('en patient som inte kom med räknas fortfarande', () => {
    const exported = edit(withPatients('a'), 'a');
    const later = edit(addPatient(exported, settings, 'b').data, 'b');
    expect(exportedChange(exported, AT)(later).andringarSedanExport).toBe(1);
  });

  test('annat patientnummer eller skapandetid räknas inte som en ändring', () => {
    const exported = edit(withPatients('a'), 'a');
    const later = {
      ...exported, nastaNummer: 10,
      patienter: [{ ...exported.patienter[0], nummer: 9, skapad: AT, andrad: AT }],
    };
    expect(exportedChange(exported, AT)(later).andringarSedanExport).toBe(0);
  });

  test('räknaren höjs aldrig, och en nyare export behålls', () => {
    const exported = edit(withPatients('a'), 'a');
    const newer = '2026-11-26T13:00:00.000Z';
    const later = {
      ...addPatient(exported, settings, 'b').data, andringarSedanExport: 0, senasteExport: newer,
    };
    expect(exportedChange(exported, AT)(later)).toBe(later);
  });

  test('samma resultat varje gång', () => {
    const data = edit(withPatients('a'), 'a');
    const change = exportedChange(data, AT);
    expect(change(data)).toEqual(change(data));
    const once = change(data);
    expect(change(once)).toBe(once);
  });
});

describe('mergeChange', () => {
  test('lägger till och räknar', () => {
    const current = withPatients('a');
    const merge = mergeChange(edit(withPatients('a', 'b'), 'a'));
    const next = merge.change(current);
    expect(ids(next)).toEqual(['a', 'b']);
    expect(merge.result()).toEqual({ added: 1, updated: 1, renumbered: [] });
    loadable(next);
  });

  test('ger samma objekt när inget är nytt', () => {
    const current = withPatients('a');
    const merge = mergeChange(current);
    expect(merge.change(current)).toBe(current);
    expect(merge.result()).toEqual({ added: 0, updated: 0, renumbered: [] });
  });

  test('anger inlästa patienter som fick nytt nummer', () => {
    const current = withPatients('a');
    const merge = mergeChange(addPatient(emptyData(), settings, 'b').data);
    merge.change(current);
    expect(merge.result()).toEqual({ added: 1, updated: 0, renumbered: [{ id: 'b', from: 1, to: 2 }] });
  });

  test('ändrar ingenting om resultatet inte går att läsa in', () => {
    const incoming = withPatients('b');
    incoming.patienter[0].nummer = Number.MAX_SAFE_INTEGER;
    const current = withPatients('a');
    const merge = mergeChange(incoming);
    expect(merge.change(current)).toBe(current);
    expect(merge.result()).toBeNull();
  });
});

describe('replaceChange', () => {
  test('byter ut de bekräftade patienterna mot filens', () => {
    const current = edit(withPatients('a', 'b', 'c'), 'a');
    const incoming = withPatients('x');
    const next = replaceChange(incoming, ['a', 'b', 'c'])(current);
    expect(next).toMatchObject({ nastaNummer: 4, andringarSedanExport: 0, settings });
    expect(next.patienter).toEqual(incoming.patienter);
    loadable(next);
  });

  test('filens version gäller även när den lokala är nyare', () => {
    const incoming = withPatients('a');
    const current = edit(incoming, 'a');
    expect(replaceChange(incoming, ['a'])(current).patienter).toEqual(incoming.patienter);
  });

  test('en patient som har tillkommit efter bekräftelsen behålls', () => {
    const current = withPatients('a', 'sen');
    const next = replaceChange(withPatients('x', 'y'), ['a'])(current);
    expect(ids(next).sort()).toEqual(['sen', 'x', 'y']);
    expect(new Set(next.patienter.map(p => p.nummer)).size).toBe(3);
    expect(next.andringarSedanExport).toBe(1);
    loadable(next);
  });

  test('de lokala inställningarna behålls, filens används bara när lokala saknas', () => {
    const other = { ...settings, enhet: 'Annan' };
    const current = withPatients('a');
    expect(replaceChange({ ...emptyData(), settings: other }, ['a'])(current).settings).toEqual(settings);
    expect(replaceChange(emptyData(), ['a'])(current).settings).toEqual(settings);
    const none = emptyData();
    expect(replaceChange({ ...emptyData(), settings: other }, [])(none).settings).toEqual(other);
  });

  test('ger samma objekt när inget ska bytas', () => {
    const current = emptyData();
    expect(replaceChange(emptyData(), [])(current)).toBe(current);
  });
});

describe('clearChange', () => {
  test('tar bort de bekräftade patienterna och behåller inställningarna', () => {
    const current = edit(withPatients('a', 'b'), 'a');
    const next = clearChange(['a', 'b'])(current);
    expect(next).toEqual({ ...emptyData(), settings, nastaNummer: 3 });
    loadable(next);
  });

  test('patientnummer återanvänds inte, och senaste export behålls', () => {
    const current = exportedChange(withPatients('a', 'b'), AT)(withPatients('a', 'b'));
    const next = clearChange(['a', 'b'])(current);
    expect(next).toMatchObject({ senasteExport: AT, andringarSedanExport: 0 });
    expect(addPatient(next, settings, 'c').patient.nummer).toBe(3);
  });

  test('en patient som har tillkommit efter bekräftelsen behålls', () => {
    const next = clearChange(['a'])(edit(withPatients('a', 'sen'), 'sen'));
    expect(next.patienter.map((p: Patient) => p.id)).toEqual(['sen']);
    expect(next).toMatchObject({ nastaNummer: 3, andringarSedanExport: 1 });
    loadable(next);
  });

  test('ger samma objekt när patienterna redan är borta', () => {
    const current = withPatients('a');
    expect(clearChange(['borta'])(current)).toBe(current);
  });
});

describe('removeDemoChange', () => {
  test('tar bara bort övningspatienter', () => {
    const current = edit(withPatients('ovning-1', 'riktig', 'ovning-2'), 'riktig');
    const next = removeDemoChange(['ovning-1', 'ovning-2'])(current);
    expect(ids(next)).toEqual(['riktig']);
    expect(next.patienter[0]).toBe(current.patienter[1]);
    expect(next).toMatchObject({ nastaNummer: 4, andringarSedanExport: 1 });
    loadable(next);
  });

  test('en riktig patient tas inte bort även om den finns i listan', () => {
    const current = withPatients('riktig');
    expect(removeDemoChange(['riktig'])(current)).toBe(current);
  });

  test('en övningspatient som har tillkommit efter bekräftelsen behålls', () => {
    const next = removeDemoChange(['ovning-1'])(withPatients('ovning-1', 'ovning-2'));
    expect(ids(next)).toEqual(['ovning-2']);
  });
});

describe('övningsdata och patientnummer', () => {
  test('efter övningsdata och borttagning delas inga gamla nummer ut igen', () => {
    const real = { ...withPatients('a'), nastaNummer: 50 };
    const loaded = replaceChange(createDemoData(), ['a'])(real);
    const cleared = removeDemoChange(loaded.patienter.map(p => p.id))(loaded);
    expect(cleared).toMatchObject({ patienter: [], nastaNummer: 50 });
  });
});
