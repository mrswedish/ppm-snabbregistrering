import { describe, expect, test, vi } from 'vitest';
import { setAnswer } from '../src/domain/flow';
import {
  STORAGE_KEY, addPatient, emptyData, parseAppData, removePatient, upsertPatient,
} from '../src/domain/storage';
import { createStore, newPatientChange, type Change, type StoreState } from '../src/domain/store';
import type { AppData, Settings } from '../src/domain/types';

const settings: Settings = {
  sjukhus: 'Sjukhus C', enhet: 'Kirurgisk vårdavdelning', datum: '2026-11-26',
  moduler: ['fall'],
};

const fakeStorage = (initial?: string) => {
  const items = new Map<string, string>(initial === undefined ? [] : [[STORAGE_KEY, initial]]);
  const box = {
    full: false,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => {
      if (box.full) throw new Error('QuotaExceededError');
      items.set(key, value);
    }),
    remove: () => void items.delete(STORAGE_KEY),
    raw: () => items.get(STORAGE_KEY) ?? null,
    write: (value: string) => void items.set(STORAGE_KEY, value),
  };
  return box;
};

const add = (id: string): Change => data => addPatient(data, settings, id).data;

function dataOf(state: StoreState): AppData {
  if ('error' in state) throw new Error(state.error);
  return state.data;
}

const ids = (state: StoreState) => dataOf(state).patienter.map(p => p.id);

describe('createStore', () => {
  test('en ändring sparas', () => {
    const storage = fakeStorage();
    const state = createStore(storage).apply(add('a'));
    expect(ids(state)).toEqual(['a']);
    expect(JSON.parse(storage.raw()!).patienter).toHaveLength(1);
    expect(state).toMatchObject({ ok: true, unsaved: false });
  });

  test('inget skrivs vid start eller omläsning', () => {
    const storage = fakeStorage();
    const store = createStore(storage);
    store.refresh();
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  test('en ändring görs på det som en annan flik har sparat', () => {
    const storage = fakeStorage();
    const first = createStore(storage);
    const second = createStore(storage);
    second.apply(add('b'));
    const state = first.apply(add('a'));
    expect(ids(state)).toEqual(['b', 'a']);
    expect(dataOf(state).patienter.map(p => p.nummer)).toEqual([1, 2]);
  });

  test('en patient som tagits bort i en annan flik återuppstår inte', () => {
    const storage = fakeStorage();
    const first = createStore(storage);
    first.apply(add('a'));
    createStore(storage).apply(data => removePatient(data, 'a'));
    const state = first.apply(data => {
      const patient = data.patienter.find(p => p.id === 'a');
      return patient
        ? upsertPatient(data, setAnswer(patient, 'F1', { kind: 'choice', value: 'ja' }))
        : data;
    });
    expect(ids(state)).toEqual([]);
  });

  test('borttagen nyckel ger tom data', () => {
    const storage = fakeStorage();
    const store = createStore(storage);
    store.apply(add('a'));
    storage.remove();
    expect(dataOf(store.refresh())).toEqual(emptyData());
    expect(storage.raw()).toBeNull();
  });

  test('trasigt innehåll skrivs aldrig över', () => {
    const storage = fakeStorage('{trasig');
    const store = createStore(storage);
    expect(store.state).toMatchObject({ ok: false, raw: '{trasig' });
    store.refresh();
    store.apply(add('a'));
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.raw()).toBe('{trasig');
  });

  test('innehåll som blir oläsligt under körning skrivs inte över', () => {
    const storage = fakeStorage();
    const store = createStore(storage);
    store.apply(add('a'));
    storage.write('{trasig');
    storage.setItem.mockClear();
    expect(store.apply(add('b'))).toMatchObject({ ok: false, raw: '{trasig' });
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  test('misslyckad sparning behåller ändringen och sparar den senare', () => {
    const storage = fakeStorage();
    const store = createStore(storage);
    storage.full = true;
    expect(store.apply(add('a'))).toMatchObject({ ok: true, unsaved: true });
    const state = store.apply(add('b'));
    expect(ids(state)).toEqual(['a', 'b']);
    storage.full = false;
    expect(store.refresh()).toMatchObject({ ok: true, unsaved: false });
    expect(JSON.parse(storage.raw()!).patienter).toHaveLength(2);
  });

  test('osparade ändringar läggs ovanpå en annan fliks data', () => {
    const storage = fakeStorage();
    const first = createStore(storage);
    storage.full = true;
    first.apply(add('a'));
    storage.full = false;
    createStore(storage).apply(add('b'));
    const state = first.refresh();
    expect(ids(state)).toEqual(['b', 'a']);
    expect(state).toMatchObject({ unsaved: false });
  });

  test('börja om skriver tom data', () => {
    const storage = fakeStorage('{trasig');
    const store = createStore(storage);
    const result = store.reset();
    expect(result).toMatchObject({ saved: true });
    expect(dataOf(result.state)).toEqual(emptyData());
    expect(JSON.parse(storage.raw()!)).toEqual(emptyData());
  });

  test('börja om rör inte innehåll som har blivit läsbart', () => {
    const storage = fakeStorage('{trasig');
    const store = createStore(storage);
    storage.remove();
    createStore(storage).apply(add('b'));
    expect(ids(store.reset().state)).toEqual(['b']);
  });

  test('börja om som inte kan sparas lämnar felet kvar', () => {
    const storage = fakeStorage('{trasig');
    const store = createStore(storage);
    storage.full = true;
    expect(store.reset()).toMatchObject({ saved: false, state: { ok: false, raw: '{trasig' } });
  });
});

/** Som patientflödet ska göra: slå upp på id och rör inget om patienten saknas. */
const answer = (id: string): Change => data => {
  const patient = data.patienter.find(p => p.id === id);
  return patient
    ? upsertPatient(data, setAnswer(patient, 'F1', { kind: 'choice', value: 'ja' }))
    : data;
};

const F1_JA = { F1: { kind: 'choice', value: 'ja' } };

describe('osparade ändringar när lagringen blir oläslig', () => {
  /** En sparad patient 'gammal', därefter full lagring och sedan trasigt innehåll. */
  function broken(...queued: Change[]) {
    const storage = fakeStorage();
    const store = createStore(storage);
    store.apply(add('gammal'));
    storage.full = true;
    for (const change of queued) store.apply(change);
    storage.write('{trasig');
    storage.full = false;
    storage.setItem.mockClear();
    return { storage, store, state: store.refresh() };
  }

  function unsavedOf(state: StoreState): AppData | null {
    if (!('error' in state)) throw new Error('Väntade ett fel.');
    return state.unsavedData;
  }

  test('felet visar de osparade ändringarna, i en form som går att läsa in igen', () => {
    const { state, storage } = broken(answer('gammal'));
    const unsaved = unsavedOf(state)!;
    expect(unsaved.patienter[0].svar).toEqual(F1_JA);
    expect(parseAppData(JSON.parse(JSON.stringify(unsaved)))).toMatchObject({ ok: true });
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  test('utan osparade ändringar finns inget att ladda ner', () => {
    expect(unsavedOf(broken().state)).toBeNull();
    expect(unsavedOf(createStore(fakeStorage('{trasig')).state)).toBeNull();
  });

  test('en ändring som görs när lagringen inte går att läsa köas', () => {
    const storage = fakeStorage();
    const store = createStore(storage);
    store.apply(add('gammal'));
    storage.write('{trasig');
    storage.setItem.mockClear();
    const state = store.apply(answer('gammal'));
    expect(unsavedOf(state)!.patienter[0].svar).toEqual(F1_JA);
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  test('börja om kör kön på den tomma datan', () => {
    const { store, storage } = broken(add('ny'), answer('ny'));
    const { state, saved } = store.reset();
    expect(saved).toBe(true);
    expect(ids(state)).toEqual(['ny']);
    expect(dataOf(state).patienter[0].svar).toEqual(F1_JA);
    expect(JSON.parse(storage.raw()!).patienter).toHaveLength(1);
    expect(state).toMatchObject({ unsaved: false, lost: null });
  });

  test('en ändrad patient som bara fanns i det gamla innehållet redovisas som förlorad', () => {
    const { store } = broken(answer('gammal'));
    const { state } = store.reset();
    expect(ids(state)).toEqual([]);
    expect(state.lost!.patienter).toMatchObject([{ id: 'gammal', nummer: 1, svar: F1_JA }]);
    expect(parseAppData(JSON.parse(JSON.stringify(state.lost)))).toMatchObject({ ok: true });
    // Beskedet ligger kvar tills användaren har tagit del av det.
    expect(store.refresh().lost).not.toBeNull();
    expect(store.acknowledgeLost().lost).toBeNull();
  });

  test('en orörd patient i det gamla innehållet redovisas inte som förlorad osparad ändring', () => {
    const { store } = broken(add('ny'));
    expect(store.reset().state.lost).toBeNull();
  });

  test('förlusten redovisas även när en annan flik har börjat om', () => {
    const { store, storage } = broken(answer('gammal'));
    storage.write(JSON.stringify(emptyData()));
    expect(store.refresh().lost!.patienter.map(p => p.id)).toEqual(['gammal']);
  });

  test('förlusten redovisas när en annan flik tar bort en patient med osparade svar', () => {
    const storage = fakeStorage();
    const store = createStore(storage);
    store.apply(add('a'));
    storage.full = true;
    store.apply(answer('a'));
    storage.full = false;
    createStore(storage).apply(data => removePatient(data, 'a'));
    const state = store.refresh();
    expect(ids(state)).toEqual([]);
    expect(state.lost!.patienter).toMatchObject([{ id: 'a', svar: F1_JA }]);
  });

  test('två förluster med samma nummer går att ladda ner tillsammans', () => {
    const storage = fakeStorage();
    const store = createStore(storage);
    for (const id of ['a', 'b']) {
      storage.write(JSON.stringify(emptyData()));
      store.apply(add(id));
      storage.full = true;
      store.apply(answer(id));
      storage.full = false;
      storage.write(JSON.stringify(emptyData()));
      store.refresh();
    }
    const { lost } = store.refresh();
    expect(lost!.patienter.map(p => p.id)).toEqual(['a', 'b']);
    expect(parseAppData(JSON.parse(JSON.stringify(lost)))).toMatchObject({ ok: true });
  });

  test('egen borttagning av en patient med osparade svar är ingen förlust', () => {
    const storage = fakeStorage();
    const store = createStore(storage);
    store.apply(add('a'));
    storage.full = true;
    store.apply(answer('a'));
    store.apply(data => removePatient(data, 'a'));
    storage.full = false;
    expect(store.refresh()).toMatchObject({ unsaved: false, lost: null });
  });

  test('börja om som inte kan sparas behåller kön', () => {
    const { store, storage } = broken(add('ny'));
    storage.full = true;
    const failed = store.reset();
    expect(failed.saved).toBe(false);
    expect(unsavedOf(failed.state)!.patienter.map(p => p.id)).toEqual(['gammal', 'ny']);
    storage.full = false;
    expect(ids(store.reset().state)).toEqual(['ny']);
  });

  test('lyckas bara den tomma skrivningen ligger ändringarna kvar i kön', () => {
    const { store, storage } = broken(add('ny'));
    const write = storage.setItem.getMockImplementation()!;
    storage.setItem.mockImplementationOnce(write).mockImplementationOnce(() => {
      throw new Error('QuotaExceededError');
    });
    const { state } = store.reset();
    expect(state).toMatchObject({ ok: true, unsaved: true });
    expect(ids(state)).toEqual(['ny']);
    expect(ids(store.refresh())).toEqual(['ny']);
    expect(JSON.parse(storage.raw()!).patienter).toHaveLength(1);
  });
});

describe('newPatientChange', () => {
  const start = () => {
    const storage = fakeStorage(JSON.stringify({ ...emptyData(), settings }));
    return { storage, store: createStore(storage) };
  };

  test('skapar en patient med de sparade inställningarna', () => {
    const { store } = start();
    const created = newPatientChange();
    const state = store.apply(created.change);
    expect(dataOf(state).patienter).toMatchObject([{ ...settings, id: created.id() }]);
  });

  test('en köad ny patient finns kvar efter börja om, med samma id och inställningar', () => {
    const { store, storage } = start();
    const created = newPatientChange();
    storage.full = true;
    store.apply(created.change);
    store.apply(answer(created.id()!));
    storage.write('{trasig');
    storage.full = false;
    store.refresh();
    const { state } = store.reset();
    expect(dataOf(state).patienter).toMatchObject([{ ...settings, id: created.id(), svar: F1_JA }]);
    expect(state.lost).toBeNull();
  });

  test('en köad patient byter inte enhet när en annan flik ändrar inställningarna', () => {
    const { store, storage } = start();
    storage.full = true;
    store.apply(newPatientChange().change);
    storage.full = false;
    createStore(storage).apply(data => ({ ...data, settings: { ...settings, enhet: 'Annan' } }));
    expect(dataOf(store.refresh()).patienter).toMatchObject([{ enhet: settings.enhet }]);
  });

  test('utan inställningar skapas ingen patient', () => {
    const created = newPatientChange();
    expect(ids(createStore(fakeStorage()).apply(created.change))).toEqual([]);
    expect(created.id()).toBeUndefined();
  });
});

describe('newPatientChange efter en import', () => {
  test('gör ingenting om patienten redan finns', () => {
    const created = newPatientChange();
    const once = created.change({ ...emptyData(), settings });
    expect(created.change(once)).toBe(once);
  });

  test('en omkörning efter att filen har lästs in ger ingen dubblett', () => {
    const storage = fakeStorage(JSON.stringify({ ...emptyData(), settings }));
    const store = createStore(storage);
    storage.full = true;
    const exported = dataOf(store.apply(newPatientChange().change));

    // En annan flik läser in exporten med den osparade patienten.
    storage.write(JSON.stringify(exported));
    storage.full = false;
    const state = store.refresh();

    expect(ids(state)).toEqual([exported.patienter[0].id]);
    expect(parseAppData(JSON.parse(storage.raw()!))).toMatchObject({ ok: true });
  });
});
