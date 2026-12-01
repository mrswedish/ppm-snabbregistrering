// Appens tillstånd mot lagringen. Varje ändring görs på senast lästa data, så att en annan
// fliks ändringar inte skrivs över. Går lagringen inte att läsa skrivs ingenting förrän reset().
// En ändring som inte kan sparas får aldrig försvinna utan att användaren får veta det.
import { addPatient, emptyData, loadData, saveData } from './storage';
import { mergeData } from './transfer';
import type { AppData, Patient, Settings } from './types';

/**
 * Får köras igen på nyare data om sparningen misslyckas. Den ska därför slå upp patienter på id,
 * lämna datan orörd om patienten är borta och ge samma id varje gång den skapar en.
 */
export type Change = (data: AppData) => AppData;

export type StoreState = (
  | { ok: true; data: AppData; unsaved: boolean }
  /** unsavedData: datan med de ändringar som väntar på att sparas, eller null. */
  | { ok: false; raw: string; error: string; unsavedData: AppData | null }
) & {
  /** Patienter vars osparade ändringar inte gick att behålla, tills acknowledgeLost(). */
  lost: AppData | null;
};

/**
 * Skapar en patient. Körs ändringen om får den samma id och samma inställningar som första
 * gången, även om lagringen då är tömd eller inställningarna ändrade. Numret kan bli ett annat.
 */
export function newPatientChange(): { change: Change; id(): string | undefined } {
  let id: string | undefined;
  let settings: Settings | null = null;
  return {
    change: data => {
      settings ??= data.settings;
      // Patienten kan redan finnas, till exempel efter en import av en export där den kom med.
      if (!settings || data.patienter.some(p => p.id === id)) return data;
      const added = addPatient(data, settings, id);
      id = added.patient.id;
      return added.data;
    },
    id: () => id,
  };
}

/** Lägger till patienter i en samling som går att läsa in igen. */
function collect(into: AppData | null, patienter: Patient[]): AppData {
  const nastaNummer = Math.max(0, ...patienter.map(p => p.nummer)) + 1;
  return mergeData(into ?? emptyData(), { ...emptyData(), patienter, nastaNummer }).data;
}

export function createStore(storage: Pick<Storage, 'getItem' | 'setItem'>) {
  // Ändringar som inte har kunnat sparas. De läggs ovanpå det lagrade vid varje försök.
  let pending: Change[] = [];
  // Datan som den senast såg ut här, med de osparade ändringarna.
  let view = emptyData();
  // Patienterna i view som har osparade ändringar.
  let touched: Patient[] = [];
  let lost: AppData | null = null;

  function sync(change?: Change): StoreState {
    const loaded = loadData(storage);

    if ('error' in loaded) {
      const next = change ? change(view) : view;
      if (change && next !== view) {
        pending = [...pending, change];
        touched = next.patienter.filter(p => touched.includes(p) || !view.patienter.includes(p));
        view = next;
      }
      return {
        ok: false, raw: loaded.raw, error: loaded.error,
        unsavedData: pending.length > 0 ? view : null, lost,
      };
    }

    const replayed = pending.reduce((current, apply) => apply(current), loaded.data);
    // En köad ändring gör ingenting om patienten inte längre finns.
    const dropped = touched.filter(p => !replayed.patienter.some(q => q.id === p.id));
    if (dropped.length > 0) lost = collect(lost, dropped);

    const data = change ? change(replayed) : replayed;
    const saved = data === loaded.data || saveData(storage, data);
    pending = saved ? [] : change ? [...pending, change] : pending;
    touched = saved ? [] : data.patienter.filter(p => !loaded.data.patienter.includes(p));
    view = data;
    return { ok: true, data, unsaved: !saved, lost };
  }

  return {
    state: sync(),
    apply: (change: Change): StoreState => sync(change),
    /** Läser om, till exempel efter att en annan flik har skrivit. */
    refresh: (): StoreState => sync(),
    /**
     * Ersätter oläsligt innehåll med tom data och kör sedan kön på den. Får bara anropas efter
     * en bekräftelse.
     */
    reset(): { state: StoreState; saved: boolean } {
      const current = sync();
      // Innehållet kan ha blivit läsbart sedan felet visades. Då rörs det inte.
      if (current.ok) return { state: current, saved: true };
      if (!saveData(storage, emptyData())) return { state: current, saved: false };
      return { state: sync(), saved: true };
    },
    acknowledgeLost(): StoreState {
      lost = null;
      return sync();
    },
  };
}
