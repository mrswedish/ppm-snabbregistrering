// Flatfile-lagring för frågekatalogen (mätområden, frågor, kontrollpunkter, svarsval och villkor).
// Atomisk skrivning (tempfil + rename) och serialiserad skrivkö.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const CATALOG_SCHEMA = 'ppm-catalog/1';
const VALID_TAGS = new Set(['Journal', 'Hos patienten', 'Bedömning', 'Fritext']);
const VALID_TYPES = new Set(['single', 'multi', 'text']);

const opt = (id, label, extra = {}) => ({ id, label, ...extra });
const JA_NEJ = [opt('ja', 'Ja'), opt('nej', 'Nej')];
const STAMMER = [...JA_NEJ, opt('ej_aktuellt', 'Ej aktuellt')];
const PATIENTSVAR = [...JA_NEJ, opt('kan_inte', 'Patienten kan inte svara på frågan'), opt('ej_aktuellt', 'Ej aktuellt')];
const A_FALL = [
  opt('sockor', 'Antihalksockor/skor'),
  opt('bottenlage', 'Säng i bottenläge'),
  opt('ganghjalp', 'Gånghjälpmedel'),
  opt('rorelselarm', 'Rörelselarm'),
  opt('tillsyn', 'Extra tillsyn'),
  opt('extravak', 'Extravak'),
];
const A_MUN = [
  opt('munvard_hjalp', 'Hjälp med munvård/assistans/guidning vid munvård'),
  opt('proteser', 'Skötsel av protes/proteser'),
  opt('fukta', 'Fukta/skölja munnen eller ge vatten'),
  opt('var_fjarde', 'Munvård var fjärde timma eller vid behov'),
  opt('lappar', 'Smörja läppar'),
];
const A_INFART = [
  opt('fixering', 'Infart är inte väl fixerad med ett (inre) högpermeabelt förband'),
  opt('blod_vatska', 'Det finns blod eller vätska under förbandet'),
  opt('infektion', 'Instickställe med tecken på infektion'),
  opt('etikett', 'Etikett för märkning av infart saknas eller är felaktig'),
];
const A_CENTRAL = [
  opt('ja', 'Ja', { exclusive: true }),
  ...A_INFART,
  opt('datum', 'Infart är inte märkt med datum för omläggning'),
];
const A_PVK = [
  ...A_INFART,
  opt('markning', 'PVK är inte märkt med datum, klockslag och signatur'),
  opt('yttre_forband', 'PVK är inte väl fixerad med helt och rent yttre förband'),
];

export function defaultCatalog() {
  return {
    schema: CATALOG_SCHEMA,
    version: 1,
    modules: [
      { id: 'fall', label: 'Fall' },
      { id: 'mun', label: 'Ohälsa i munnen' },
      { id: 'infart', label: 'Infarter' },
    ],
    moduleQuestionIds: {
      fall: ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9'],
      mun: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9'],
      infart: ['I1', 'I2', 'I3', 'I4', 'I5', 'I6', 'I7'],
    },
    pvkQuestionIds: ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'],
    questions: {
      F1: { id: 'F1', module: 'fall', tag: 'Journal', type: 'single', label: 'Är riskbedömning gjord enligt riktlinjer?', options: JA_NEJ },
      F2: { id: 'F2', module: 'fall', tag: 'Journal', type: 'single', label: 'Hade patienten någon risk?', options: JA_NEJ, showIf: { id: 'F1', equals: 'ja' } },
      F3: { id: 'F3', module: 'fall', tag: 'Journal', type: 'single', label: 'Är en vårdplan upprättad?', options: JA_NEJ, showIf: { id: 'F2', equals: 'ja' } },
      F4: { id: 'F4', module: 'fall', tag: 'Journal', type: 'multi', label: 'Vilka åtgärder är insatta enligt journalen?', options: A_FALL, showIf: { id: 'F3', equals: 'ja' }, allowNone: true },
      F5: { id: 'F5', module: 'fall', tag: 'Journal', type: 'single', label: 'Har patienten fallit under vårdtiden på aktuell avdelning?', options: [opt('ja_avd', 'Ja, på aktuell avd'), opt('ja_annan', 'Ja, på annan avd eller akutmott'), opt('nej', 'Nej')] },
      F6: { id: 'F6', module: 'fall', tag: 'Hos patienten', type: 'multi', label: 'Vid besök hos patienten, vilka åtgärder är genomförda?', options: A_FALL, allowNone: true },
      F7: { id: 'F7', module: 'fall', tag: 'Bedömning', type: 'single', label: 'Stämmer åtgärderna hos patienten med åtgärderna i vårdplanen?', options: STAMMER },
      F8: { id: 'F8', module: 'fall', tag: 'Hos patienten', type: 'single', label: 'Är du rädd för att ramla när du är uppe och rör dig på avdelningen?', options: PATIENTSVAR },
      F9: { id: 'F9', module: 'fall', tag: 'Fritext', type: 'text', label: 'Övriga kommentarer och observationer, fall', options: [] },

      M1: { id: 'M1', module: 'mun', tag: 'Journal', type: 'single', label: 'Är riskbedömning gjord enligt riktlinjer?', options: JA_NEJ },
      M2: { id: 'M2', module: 'mun', tag: 'Journal', type: 'single', label: 'Hade patienten någon risk?', options: JA_NEJ, showIf: { id: 'M1', equals: 'ja' } },
      M3: { id: 'M3', module: 'mun', tag: 'Journal', type: 'single', label: 'Är en vårdplan upprättad?', options: JA_NEJ, showIf: { id: 'M2', equals: 'ja' } },
      M4: { id: 'M4', module: 'mun', tag: 'Journal', type: 'multi', label: 'Vilka åtgärder är insatta enligt journalen?', options: A_MUN, showIf: { id: 'M3', equals: 'ja' }, allowNone: true },
      M5: { id: 'M5', module: 'mun', tag: 'Hos patienten', type: 'multi', label: 'Vid besök hos patienten, vilka åtgärder är genomförda?', options: [...A_MUN, opt('annat', 'Annat', { hasText: true })], allowNone: true },
      M6: { id: 'M6', module: 'mun', tag: 'Bedömning', type: 'single', label: 'Stämmer åtgärderna hos patienten med åtgärderna i vårdplanen?', options: STAMMER },
      M7: { id: 'M7', module: 'mun', tag: 'Hos patienten', type: 'single', label: 'Patientens mun är utan anmärkning vid inspektion', options: JA_NEJ },
      M8: { id: 'M8', module: 'mun', tag: 'Hos patienten', type: 'single', label: 'Har du fått borsta tänderna under vårdtiden?', options: PATIENTSVAR },
      M9: { id: 'M9', module: 'mun', tag: 'Fritext', type: 'text', label: 'Övriga kommentarer och observationer, ohälsa i munnen', options: [] },

      I1: { id: 'I1', module: 'infart', tag: 'Hos patienten', type: 'single', label: 'Har patienten CVK eller CDK eller subkutan venport med nål i?', options: JA_NEJ },
      I2: { id: 'I2', module: 'infart', tag: 'Journal', type: 'single', label: 'Är daglig inspektion av infarten dokumenterad?', options: JA_NEJ, showIf: { id: 'I1', equals: 'ja' } },
      I3: { id: 'I3', module: 'infart', tag: 'Journal', type: 'single', label: 'Är omläggning enligt rutin av infarten dokumenterad?', options: JA_NEJ, showIf: { id: 'I1', equals: 'ja' } },
      I4: { id: 'I4', module: 'infart', tag: 'Hos patienten', type: 'multi', label: 'Är infarten utan anmärkning vid klinisk inspektion?', options: A_CENTRAL, showIf: { id: 'I1', equals: 'ja' } },
      I5: { id: 'I5', module: 'infart', tag: 'Hos patienten', type: 'single', label: 'Har patienten perifer venkateter (PVK)?', options: JA_NEJ },
      I6: { id: 'I6', module: 'infart', tag: 'Hos patienten', type: 'single', label: 'Antal PVK', options: [opt('1', '1'), opt('2', '2'), opt('3', '3')], showIf: { id: 'I5', equals: 'ja' } },
      I7: { id: 'I7', module: 'infart', tag: 'Fritext', type: 'text', label: 'Övriga kommentarer och observationer, infarter', options: [] },

      P1: { id: 'P1', module: 'infart', tag: 'Journal', type: 'single', label: 'Finns datum för insättning i journaltabell?', options: JA_NEJ },
      P2: { id: 'P2', module: 'infart', tag: 'Journal', type: 'single', label: 'Är daglig inspektion av infarten dokumenterad?', options: JA_NEJ },
      P3: { id: 'P3', module: 'infart', tag: 'Journal', type: 'single', label: 'Har infarten suttit längre än 72 h?', options: JA_NEJ },
      P4: { id: 'P4', module: 'infart', tag: 'Fritext', type: 'text', label: 'Kommentar', options: [] },
      P5: { id: 'P5', module: 'infart', tag: 'Hos patienten', type: 'single', label: 'Är PVK utan anmärkning utvändigt vid klinisk inspektion?', options: [...JA_NEJ, opt('borttagen', 'PVK borttagen')] },
      P6: { id: 'P6', module: 'infart', tag: 'Hos patienten', type: 'multi', label: 'Anmärkningar utvändigt vid klinisk inspektion', options: A_PVK, showIf: { id: 'P5', equals: 'nej' }, allowNone: true },
      P7: { id: 'P7', module: 'infart', tag: 'Fritext', type: 'text', label: 'Kommentar efter inspektion', options: [] },
    },
  };
}

function makeError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/å|ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 20) || 'val';
}

function normalizeOptions(type, rawOptions) {
  if (type === 'text') return [];
  if (!Array.isArray(rawOptions) || rawOptions.length === 0) {
    throw makeError('Lägg till minst ett svarsalternativ.');
  }
  const usedIds = new Set();
  const options = [];
  for (const item of rawOptions) {
    const label = typeof item?.label === 'string' ? item.label.trim() : '';
    if (!label) throw makeError('Alla svarsalternativ måste ha en text.');
    let id = typeof item?.id === 'string' && /^[a-z0-9_-]{1,40}$/.test(item.id.trim())
      ? item.id.trim()
      : slugify(label);
    let candidate = id;
    let suffix = 2;
    while (usedIds.has(candidate)) candidate = `${id}_${suffix++}`;
    usedIds.add(candidate);
    const cleaned = { id: candidate, label };
    if (type === 'multi' && item?.exclusive) cleaned.exclusive = true;
    if (type === 'multi' && item?.hasText) cleaned.hasText = true;
    options.push(cleaned);
  }
  return options;
}

function validateShowIf(catalog, moduleId, questionId, showIf) {
  if (showIf === undefined || showIf === null) return undefined;
  if (typeof showIf !== 'object' || typeof showIf.id !== 'string' || typeof showIf.equals !== 'string') {
    throw makeError('Ogiltigt visningsvillkor.');
  }
  const ids = catalog.moduleQuestionIds[moduleId] ?? [];
  const parentIdx = ids.indexOf(showIf.id);
  const selfIdx = questionId ? ids.indexOf(questionId) : ids.length;
  if (parentIdx === -1 || (selfIdx !== -1 && parentIdx >= selfIdx)) {
    throw makeError('Villkorsfrågan måste ligga före den aktuella frågan i samma område.');
  }
  const parent = catalog.questions[showIf.id];
  if (!parent || parent.type !== 'single' || !parent.options.some(o => o.id === showIf.equals)) {
    throw makeError('Villkoret måste peka på ett giltigt svarsval i en enkelvalsfråga.');
  }
  return { id: showIf.id, equals: showIf.equals };
}

export function createCatalogStore(catalogFile) {
  let seq = 0;
  let queue = Promise.resolve();

  function enqueue(task) {
    const run = queue.then(task, task);
    queue = run.then(() => {}, () => {});
    return run;
  }

  async function writeCatalog(catalog) {
    await mkdir(path.dirname(catalogFile), { recursive: true });
    const tmp = `${catalogFile}.${process.pid}.${++seq}.tmp`;
    await writeFile(tmp, JSON.stringify(catalog, null, 2) + '\n', 'utf8');
    await rename(tmp, catalogFile);
  }

  async function readOrSeed() {
    try {
      const raw = await readFile(catalogFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed?.schema !== CATALOG_SCHEMA) {
        throw makeError('Katalogfilen har fel schema.', 500);
      }
      return parsed;
    } catch (err) {
      if (err && typeof err === 'object' && err.code === 'ENOENT') {
        const seeded = defaultCatalog();
        await writeCatalog(seeded);
        return seeded;
      }
      throw err;
    }
  }

  async function getCatalog() {
    return enqueue(() => readOrSeed());
  }

  async function createModule({ label }) {
    const clean = typeof label === 'string' ? label.trim() : '';
    if (!clean) throw makeError('Ange mätområdets namn.');
    if (clean.length > 60) throw makeError('Namnet får vara högst 60 tecken.');

    return enqueue(async () => {
      const catalog = await readOrSeed();
      if (catalog.modules.some(m => m.label.toLowerCase() === clean.toLowerCase())) {
        throw makeError('Det finns redan ett mätområde med det namnet.');
      }
      const id = `m_${slugify(clean)}_${randomUUID().slice(0, 4)}`;
      const mod = { id, label: clean };
      catalog.modules.push(mod);
      catalog.moduleQuestionIds[id] = [];
      catalog.version++;
      await writeCatalog(catalog);
      return { module: mod, catalog };
    });
  }

  async function updateModule(id, { label, archived }) {
    return enqueue(async () => {
      const catalog = await readOrSeed();
      const mod = catalog.modules.find(m => m.id === id);
      if (!mod) throw makeError('Mätområdet hittades inte.', 404);

      if (label !== undefined) {
        const clean = String(label).trim();
        if (!clean) throw makeError('Ange mätområdets namn.');
        if (clean.length > 60) throw makeError('Namnet får vara högst 60 tecken.');
        if (catalog.modules.some(m => m.id !== id && m.label.toLowerCase() === clean.toLowerCase())) {
          throw makeError('Det finns redan ett mätområde med det namnet.');
        }
        mod.label = clean;
      }
      if (archived !== undefined) {
        const nextArchived = Boolean(archived);
        const remainingActive = catalog.modules.filter(m => (m.id === id ? !nextArchived : !m.archived)).length;
        if (remainingActive === 0) throw makeError('Minst ett mätområde måste vara aktivt.');
        if (nextArchived) mod.archived = true;
        else delete mod.archived;
      }
      catalog.version++;
      await writeCatalog(catalog);
      return { module: mod, catalog };
    });
  }

  async function createQuestion({ module: moduleId, tag, type, label, options, showIf, allowNone }) {
    const cleanLabel = typeof label === 'string' ? label.trim() : '';
    if (!cleanLabel) throw makeError('Ange frågetext.');
    if (!VALID_TAGS.has(tag)) throw makeError('Välj en giltig kategori.');
    if (!VALID_TYPES.has(type)) throw makeError('Välj en giltig frågetyp.');
    const cleanedOptions = normalizeOptions(type, options);

    return enqueue(async () => {
      const catalog = await readOrSeed();
      if (!catalog.modules.some(m => m.id === moduleId)) {
        throw makeError('Mätområdet finns inte.');
      }
      const validShowIf = validateShowIf(catalog, moduleId, null, showIf);
      const id = `Q${randomUUID().slice(0, 6).toUpperCase()}`;
      const question = {
        id,
        module: moduleId,
        tag,
        type,
        label: cleanLabel,
        options: cleanedOptions,
        ...(validShowIf ? { showIf: validShowIf } : {}),
        ...(type === 'multi' && allowNone ? { allowNone: true } : {}),
      };
      catalog.questions[id] = question;
      catalog.moduleQuestionIds[moduleId] = [...(catalog.moduleQuestionIds[moduleId] ?? []), id];
      catalog.version++;
      await writeCatalog(catalog);
      return { question, catalog };
    });
  }

  async function updateQuestion(id, { label, tag, type, options, showIf, allowNone, archived }) {
    return enqueue(async () => {
      const catalog = await readOrSeed();
      const existing = catalog.questions[id];
      if (!existing) throw makeError('Frågan hittades inte.', 404);

      const nextLabel = label !== undefined ? String(label).trim() : existing.label;
      if (!nextLabel) throw makeError('Ange frågetext.');
      const nextTag = tag !== undefined ? tag : existing.tag;
      if (!VALID_TAGS.has(nextTag)) throw makeError('Ogiltig kategori.');
      const nextType = type !== undefined ? type : existing.type;
      if (!VALID_TYPES.has(nextType)) throw makeError('Ogiltig frågetyp.');
      const nextOptions = options !== undefined
        ? normalizeOptions(nextType, options)
        : (nextType === 'text' ? [] : existing.options);
      const isPvk = catalog.pvkQuestionIds.includes(id);
      const nextShowIf = showIf !== undefined
        ? (isPvk ? existing.showIf : validateShowIf(catalog, existing.module, id, showIf))
        : existing.showIf;
      const nextAllowNone = nextType === 'multi'
        ? (allowNone !== undefined ? Boolean(allowNone) : Boolean(existing.allowNone))
        : false;
      const nextArchived = archived !== undefined ? Boolean(archived) : Boolean(existing.archived);

      const updated = {
        id: existing.id,
        module: existing.module,
        tag: nextTag,
        type: nextType,
        label: nextLabel,
        options: nextOptions,
        ...(nextShowIf ? { showIf: nextShowIf } : {}),
        ...(nextAllowNone ? { allowNone: true } : {}),
        ...(nextArchived ? { archived: true } : {}),
      };
      catalog.questions[id] = updated;
      catalog.version++;
      await writeCatalog(catalog);
      return { question: updated, catalog };
    });
  }

  async function reorderModuleQuestions(moduleId, orderedIds) {
    return enqueue(async () => {
      const catalog = await readOrSeed();
      const current = catalog.moduleQuestionIds[moduleId];
      if (!current) throw makeError('Mätområdet hittades inte.', 404);
      if (
        !Array.isArray(orderedIds)
        || orderedIds.length !== current.length
        || new Set(orderedIds).size !== current.length
        || !orderedIds.every(id => current.includes(id))
      ) {
        throw makeError('Ogiltig frågeordning.');
      }
      // Kontrollera att alla föräldrafrågor fortfarande ligger före sina följdfrågor.
      for (let i = 0; i < orderedIds.length; i++) {
        const q = catalog.questions[orderedIds[i]];
        if (q?.showIf) {
          const parentIdx = orderedIds.indexOf(q.showIf.id);
          if (parentIdx === -1 || parentIdx >= i) {
            throw makeError(`"${q.label}" kan inte ligga före sin villkorsfråga.`);
          }
        }
      }
      catalog.moduleQuestionIds[moduleId] = [...orderedIds];
      catalog.version++;
      await writeCatalog(catalog);
      return { catalog };
    });
  }

  async function deleteOrArchiveQuestion(id, hasExistingAnswers) {
    return enqueue(async () => {
      const catalog = await readOrSeed();
      const existing = catalog.questions[id];
      if (!existing) throw makeError('Frågan hittades inte.', 404);
      const isPvk = catalog.pvkQuestionIds.includes(id);
      const hasDependent = Object.values(catalog.questions).some(
        q => q.id !== id && !q.archived && q.showIf?.id === id,
      );
      if (hasDependent && !hasExistingAnswers) {
        throw makeError('Andra frågor har villkor kopplade till den här frågan. Ta bort villkoret eller arkivera frågan i stället.');
      }
      if (hasExistingAnswers || isPvk) {
        catalog.questions[id] = { ...existing, archived: true };
        catalog.version++;
        await writeCatalog(catalog);
        return { archived: true, catalog };
      }
      delete catalog.questions[id];
      catalog.moduleQuestionIds[existing.module] = (catalog.moduleQuestionIds[existing.module] ?? []).filter(q => q !== id);
      catalog.version++;
      await writeCatalog(catalog);
      return { archived: false, catalog };
    });
  }

  return {
    getCatalog,
    createModule,
    updateModule,
    createQuestion,
    updateQuestion,
    reorderModuleQuestions,
    deleteOrArchiveQuestion,
    catalogFile,
  };
}
