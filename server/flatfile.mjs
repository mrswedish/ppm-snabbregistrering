// Flatfile-lagring i JSON med serialiserad skrivkö och atomisk skrivning (tempfil + rename).
// Gjort så att flera användare kan läsa och spara samtidigt utan att skriva över varandra.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SCHEMA = 'ppm-snabb/1';
const ISO_PERIOD = /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/;
const MODULE_ID_PATTERN = /^[a-z0-9_-]{1,40}$/;
const PATIENT_KEYS = new Set([
  'sjukhus', 'enhet', 'datum', 'moduler', 'id', 'nummer', 'status', 'svar', 'skapad', 'andrad',
]);

export function emptyData() {
  return {
    schema: SCHEMA,
    settings: null,
    patienter: [],
    nastaNummer: 1,
    andringarSedanExport: 0,
    senasteExport: null,
  };
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTime(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function isCount(value, min) {
  return Number.isSafeInteger(value) && value >= min;
}

export function isValidPatient(value) {
  if (!isObject(value)) return false;
  if (!Object.keys(value).every(k => PATIENT_KEYS.has(k))) return false;
  if (typeof value.id !== 'string' || value.id.trim() === '') return false;
  if (!isCount(value.nummer, 1)) return false;
  if (value.status !== 'utkast' && value.status !== 'sparad') return false;
  if (typeof value.sjukhus !== 'string' || value.sjukhus.trim() === '') return false;
  if (typeof value.enhet !== 'string' || value.enhet.trim() === '') return false;
  if (
    typeof value.datum !== 'string'
    || !ISO_PERIOD.test(value.datum)
    || Number.isNaN(Date.parse(value.datum.length === 7 ? `${value.datum}-01` : value.datum))
  ) {
    return false;
  }
  if (!Array.isArray(value.moduler) || value.moduler.length === 0) return false;
  if (new Set(value.moduler).size !== value.moduler.length) return false;
  if (!value.moduler.every(m => typeof m === 'string' && MODULE_ID_PATTERN.test(m))) return false;
  if (!isTime(value.skapad) || !isTime(value.andrad)) return false;
  if (!isObject(value.svar)) return false;
  return true;
}

function parseStoredData(input) {
  if (!isObject(input) || input.schema !== SCHEMA) {
    throw new Error('Datafilen har ogiltigt schema.');
  }
  if (!Array.isArray(input.patienter) || !isCount(input.nastaNummer, 1)) {
    throw new Error('Datafilen har ogiltigt format.');
  }
  for (const patient of input.patienter) {
    if (!isValidPatient(patient)) {
      throw new Error('Datafilen innehåller en ogiltig patientpost.');
    }
  }
  return {
    schema: SCHEMA,
    settings: null,
    patienter: input.patienter,
    nastaNummer: input.nastaNummer,
    andringarSedanExport: 0,
    senasteExport: null,
  };
}

/**
 * Skapar en flatfile-databas ovanpå en enda JSON-fil.
 * Alla skrivningar körs i ordning via en intern kö och skrivs atomiskt via tempfil + rename.
 */
export function createFlatfileStore(filePath) {
  let version = 1;
  let seq = 0;
  let queue = Promise.resolve();

  function enqueue(task) {
    const run = queue.then(task, task);
    queue = run.then(() => {}, () => {});
    return run;
  }

  async function readFromDisk() {
    try {
      const raw = await readFile(filePath, 'utf8');
      return parseStoredData(JSON.parse(raw));
    } catch (err) {
      if (err && typeof err === 'object' && err.code === 'ENOENT') {
        return emptyData();
      }
      throw err;
    }
  }

  async function writeToDisk(data) {
    await mkdir(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.${++seq}.tmp`;
    await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
    await rename(tmp, filePath);
  }

  async function getState() {
    return enqueue(async () => {
      const data = await readFromDisk();
      return { data, version };
    });
  }

  /**
   * Slår ihop ändringar från en klient mot aktuell fil på disk.
   * - `remove`: patient-id som ska tas bort (andra användares patienter rörs inte).
   * - `upsert`: nya eller ändrade patienter. Vid känt id vinner nyast `andrad` och serverns
   *   `nummer` behålls. Nya patienter vars nummer redan är upptaget får nästa lediga nummer.
   */
  async function sync({ upsert = [], remove = [] }) {
    if (!Array.isArray(upsert) || !Array.isArray(remove)) {
      throw new Error('Ogiltig synkbegäran.');
    }
    for (const id of remove) {
      if (typeof id !== 'string' || id === '') throw new Error('Ogiltigt patient-id vid borttagning.');
    }
    for (const patient of upsert) {
      if (!isValidPatient(patient)) throw new Error('Ogiltig patientpost i synkbegäran.');
    }

    return enqueue(async () => {
      const current = await readFromDisk();
      const removeSet = new Set(remove);
      let changed = false;

      const patienter = current.patienter.filter(p => {
        if (removeSet.has(p.id)) {
          changed = true;
          return false;
        }
        return true;
      });

      const indexById = new Map(patienter.map((p, i) => [p.id, i]));
      const taken = new Set(patienter.map(p => p.nummer));
      const reserved = new Set([...patienter, ...upsert].map(p => p.nummer));
      let free = current.nastaNummer;
      const renumbered = [];

      for (const incoming of upsert) {
        const index = indexById.get(incoming.id);
        if (index !== undefined) {
          const existing = patienter[index];
          // Nyare eller lika sen ändring uppdaterar patienten men behåller serverns nummer.
          if (Date.parse(incoming.andrad) >= Date.parse(existing.andrad)) {
            const next = { ...incoming, nummer: existing.nummer };
            if (JSON.stringify(next) !== JSON.stringify(existing)) {
              patienter[index] = next;
              changed = true;
            }
          }
          continue;
        }

        let { nummer } = incoming;
        if (taken.has(nummer)) {
          while (reserved.has(free)) free++;
          nummer = free;
          reserved.add(nummer);
          renumbered.push({ id: incoming.id, from: incoming.nummer, to: nummer });
        }
        taken.add(nummer);
        indexById.set(incoming.id, patienter.length);
        patienter.push({ ...incoming, nummer });
        changed = true;
      }

      const nastaNummer = patienter.reduce(
        (max, p) => Math.max(max, p.nummer + 1),
        current.nastaNummer,
      );

      const nextData = {
        ...current,
        patienter,
        nastaNummer,
      };

      if (changed || nastaNummer !== current.nastaNummer) {
        await writeToDisk(nextData);
        version++;
      }

      return { data: nextData, version, changed, renumbered };
    });
  }

  return { getState, sync, filePath };
}
