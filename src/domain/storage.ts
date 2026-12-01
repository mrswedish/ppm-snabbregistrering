// localStorage och patientnummer.
// Appen skriver aldrig över lagrat innehåll som parseAppData avvisar. Därför avvisas allt vid
// minsta fel, och funktionerna här får bara skapa data som parseAppData godtar.
import { getCatalog, type Question } from './catalog';
import { visibleSteps } from './flow';
import type { Answers, AppData, ModuleId, Patient, Settings } from './types';

export const STORAGE_KEY = 'ppm_snabbregistrering_v1';

export function emptyData(): AppData {
  return {
    schema: 'ppm-snabb/1', settings: null, patienter: [],
    nastaNummer: 1, andringarSedanExport: 0, senasteExport: null,
  };
}

export type LoadResult =
  | { ok: true; data: AppData }
  | { ok: false; raw: string; error: string };

export function loadData(storage: Pick<Storage, 'getItem'>): LoadResult {
  let raw: string | null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return { ok: false, raw: '', error: 'Webbläsarens lagring går inte att läsa.' };
  }
  if (raw === null) return { ok: true, data: emptyData() };

  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    return { ok: false, raw, error: 'Innehållet är inte giltig JSON.' };
  }
  const result = parseAppData(input);
  return 'error' in result ? { ok: false, raw, error: result.error } : result;
}

export function saveData(storage: Pick<Storage, 'setItem'>, data: AppData): boolean {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

// randomUUID saknas i vissa webbläsare när sidan inte är en säker kontext.
function newId(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function addPatient(
  data: AppData, settings: Settings, id: string = newId(),
): { data: AppData; patient: Patient } {
  const now = new Date().toISOString();
  // Fälten plockas ett och ett: settings kan vara en tidigare patient med fler fält.
  const patient: Patient = {
    sjukhus: settings.sjukhus, enhet: settings.enhet, datum: settings.datum,
    moduler: [...settings.moduler],
    id, nummer: data.nastaNummer, status: 'utkast', svar: {}, skapad: now, andrad: now,
  };
  return {
    data: { ...data, patienter: [...data.patienter, patient], nastaNummer: data.nastaNummer + 1 },
    patient,
  };
}

export function upsertPatient(data: AppData, patient: Patient): AppData {
  // Patienten kan komma från en vy som är äldre än datan, till exempel efter en rensning
  // i en annan flik. Det lagrade numret gäller. Bara en patient som saknas, och vars nummer
  // är upptaget, får ett nytt.
  const stored = data.patienter.find(p => p.id === patient.id);
  const taken = data.patienter.some(p => p.nummer === patient.nummer);
  const nummer = stored?.nummer ?? (taken ? data.nastaNummer : patient.nummer);
  const next = { ...patient, nummer };
  return {
    ...data,
    patienter: stored
      ? data.patienter.map(p => (p.id === next.id ? next : p))
      : [...data.patienter, next],
    nastaNummer: Math.max(data.nastaNummer, next.nummer + 1),
    andringarSedanExport: data.andringarSedanExport + 1,
  };
}

export function removePatient(data: AppData, id: string): AppData {
  const kept = data.patienter.filter(p => p.id !== id);
  if (kept.length === data.patienter.length) return data;
  return {
    ...data,
    patienter: kept,
    andringarSedanExport: Math.min(data.andringarSedanExport, kept.length),
  };
}

type Fields = Record<string, unknown>;

const SETTINGS_KEYS = ['sjukhus', 'enhet', 'datum', 'moduler'];
const PATIENT_KEYS = [...SETTINGS_KEYS, 'id', 'nummer', 'status', 'svar', 'skapad', 'andrad'];
const DATA_KEYS = [
  'schema', 'settings', 'patienter', 'nastaNummer', 'andringarSedanExport', 'senasteExport',
];

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Okända fält avvisas, annars skulle de kunna bära till exempel namn in i lagringen. */
const onlyKeys = (value: Fields, keys: string[]) => Object.keys(value).every(k => keys.includes(k));

const isCount = (value: unknown, min: number): value is number =>
  Number.isSafeInteger(value) && (value as number) >= min;

const isTime = (value: unknown) => typeof value === 'string' && !Number.isNaN(Date.parse(value));

function isModules(value: unknown): value is ModuleId[] {
  const catalogModules = getCatalog().modules;
  return Array.isArray(value) && value.length > 0 && new Set(value).size === value.length
    && value.every(v => catalogModules.some(m => m.id === v));
}

const ISO_PERIOD = /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/;

const isValidPeriod = (value: unknown): value is string =>
  typeof value === 'string' && ISO_PERIOD.test(value)
  && !Number.isNaN(Date.parse(value.length === 7 ? `${value}-01` : value));

const hasSettings = (value: Fields) =>
  typeof value.sjukhus === 'string' && value.sjukhus.trim() !== ''
  && typeof value.enhet === 'string' && value.enhet.trim() !== ''
  && isValidPeriod(value.datum)
  && isModules(value.moduler);

function isAnswerFor(question: Question, answer: unknown): boolean {
  if (!isObject(answer)) return false;
  const isCode = (code: unknown) => question.options.some(o => o.id === code);

  switch (answer.kind) {
    case 'skipped':
      return onlyKeys(answer, ['kind']);
    case 'text':
      return question.type === 'text' && onlyKeys(answer, ['kind', 'text'])
        && typeof answer.text === 'string';
    case 'choice':
      return question.type === 'single' && onlyKeys(answer, ['kind', 'value'])
        && isCode(answer.value);
    case 'multi': {
      const { values, other } = answer;
      if (question.type !== 'multi' || !onlyKeys(answer, ['kind', 'values', 'other'])) return false;
      if (!Array.isArray(values) || !values.every(isCode)) return false;
      if (new Set(values).size !== values.length) return false;
      if (values.length === 0 && !question.allowNone) return false;
      const chosen = question.options.filter(o => values.includes(o.id));
      if (values.length > 1 && chosen.some(o => o.exclusive)) return false;
      return other === undefined || (typeof other === 'string' && chosen.some(o => o.hasText === true));
    }
    default:
      return false;
  }
}

/** Varje svar ska höra till en fråga som visas och passa den frågan. */
function isAnswers(moduler: ModuleId[], svar: unknown): boolean {
  if (!isObject(svar)) return false;
  const steps = new Map<string, Question>(
    visibleSteps(moduler, svar as Answers).map(s => [s.key, s.question]),
  );
  return Object.entries(svar).every(([key, answer]) => {
    const question = steps.get(key);
    return question !== undefined && isAnswerFor(question, answer);
  });
}

/** Felet med patienten, eller null om den är giltig. */
function patientError(value: unknown): string | null {
  if (!isObject(value) || !onlyKeys(value, PATIENT_KEYS)) return 'har fel format';
  if (typeof value.id !== 'string' || value.id === '') return 'saknar id';
  if (!isCount(value.nummer, 1)) return 'har ett ogiltigt nummer';
  if (value.status !== 'utkast' && value.status !== 'sparad') return 'har en okänd status';
  if (!hasSettings(value)) return 'har ogiltigt sjukhus, enhet, datum eller område';
  if (!isTime(value.skapad) || !isTime(value.andrad)) return 'har en ogiltig tidpunkt';
  if (!isAnswers(value.moduler as ModuleId[], value.svar)) return 'har ett ogiltigt svar';
  return null;
}

export function parseAppData(
  input: unknown,
): { ok: true; data: AppData } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });

  if (!isObject(input) || input.schema !== 'ppm-snabb/1') {
    return fail('Innehållet är inte data från PPM snabbregistrering.');
  }
  const { settings, patienter, nastaNummer, andringarSedanExport, senasteExport } = input;
  if (
    !onlyKeys(input, DATA_KEYS)
    || !Array.isArray(patienter)
    || !isCount(nastaNummer, 1)
    || !isCount(andringarSedanExport, 0)
    || !(senasteExport === null || isTime(senasteExport))
  ) {
    return fail('Innehållet har fel format.');
  }
  if (settings !== null
    && !(isObject(settings) && onlyKeys(settings, SETTINGS_KEYS) && hasSettings(settings))) {
    return fail('De sparade inställningarna är ogiltiga.');
  }

  const ids = new Set<string>();
  const numbers = new Set<number>();
  for (const [index, value] of patienter.entries()) {
    const error = patientError(value);
    if (error) return fail(`Patientpost ${index + 1} ${error}.`);
    const { id, nummer } = value as Patient;
    if (ids.has(id) || numbers.has(nummer)) {
      return fail(`Patientpost ${index + 1} har samma id eller nummer som en annan.`);
    }
    if (nummer >= nastaNummer) return fail('Nästa patientnummer är redan använt.');
    ids.add(id);
    numbers.add(nummer);
  }
  return { ok: true, data: input as unknown as AppData };
}
