// Frågor och svarsval ur designdokumentet. Texterna får inte ändras i tysthet,
// då går resultaten inte att jämföra med tidigare mätningar.
import type { MainQuestionId, ModuleId, PvkQuestionId } from './types';

export interface Option {
  id: string;
  label: string;
  exclusive?: boolean;
  hasText?: boolean;
}

export interface Question {
  id: MainQuestionId | PvkQuestionId;
  module: ModuleId;
  tag: 'Journal' | 'Hos patienten' | 'Bedömning' | 'Fritext';
  type: 'single' | 'multi' | 'text';
  label: string;
  options: Option[];
  showIf?: { id: MainQuestionId | PvkQuestionId; equals: string };
  allowNone?: boolean; // visar "Inga"
  archived?: boolean;
}

export interface ModuleDef {
  id: ModuleId;
  label: string;
  archived?: boolean;
}

export interface Catalog {
  schema: 'ppm-catalog/1';
  version: number;
  modules: ModuleDef[];
  questions: Record<string, Question>;
  moduleQuestionIds: Record<ModuleId, string[]>;
  pvkQuestionIds: PvkQuestionId[];
}

const opt = (id: string, label: string): Option => ({ id, label });

const JA_NEJ = [opt('ja', 'Ja'), opt('nej', 'Nej')];
const STAMMER = [...JA_NEJ, opt('ej_aktuellt', 'Ej aktuellt')];
const PATIENTSVAR = [
  ...JA_NEJ,
  opt('kan_inte', 'Patienten kan inte svara på frågan'),
  opt('ej_aktuellt', 'Ej aktuellt'),
];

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

// Anmärkningar som är gemensamma för A-central och A-PVK.
const A_INFART = [
  opt('fixering', 'Infart är inte väl fixerad med ett (inre) högpermeabelt förband'),
  opt('blod_vatska', 'Det finns blod eller vätska under förbandet'),
  opt('infektion', 'Instickställe med tecken på infektion'),
  opt('etikett', 'Etikett för märkning av infart saknas eller är felaktig'),
];

const A_CENTRAL: Option[] = [
  { id: 'ja', label: 'Ja', exclusive: true },
  ...A_INFART,
  opt('datum', 'Infart är inte märkt med datum för omläggning'),
];

const A_PVK = [
  ...A_INFART,
  opt('markning', 'PVK är inte märkt med datum, klockslag och signatur'),
  opt('yttre_forband', 'PVK är inte väl fixerad med helt och rent yttre förband'),
];

export const QUESTIONS: Record<MainQuestionId | PvkQuestionId, Question> = {
  F1: {
    id: 'F1', module: 'fall', tag: 'Journal', type: 'single',
    label: 'Är riskbedömning gjord enligt riktlinjer?', options: JA_NEJ,
  },
  F2: {
    id: 'F2', module: 'fall', tag: 'Journal', type: 'single',
    label: 'Hade patienten någon risk?', options: JA_NEJ,
    showIf: { id: 'F1', equals: 'ja' },
  },
  F3: {
    id: 'F3', module: 'fall', tag: 'Journal', type: 'single',
    label: 'Är en vårdplan upprättad?', options: JA_NEJ,
    showIf: { id: 'F2', equals: 'ja' },
  },
  F4: {
    id: 'F4', module: 'fall', tag: 'Journal', type: 'multi',
    label: 'Vilka åtgärder är insatta enligt journalen?', options: A_FALL,
    showIf: { id: 'F3', equals: 'ja' }, allowNone: true,
  },
  F5: {
    id: 'F5', module: 'fall', tag: 'Journal', type: 'single',
    label: 'Har patienten fallit under vårdtiden på aktuell avdelning?',
    options: [
      opt('ja_avd', 'Ja, på aktuell avd'),
      opt('ja_annan', 'Ja, på annan avd eller akutmott'),
      opt('nej', 'Nej'),
    ],
  },
  F6: {
    id: 'F6', module: 'fall', tag: 'Hos patienten', type: 'multi',
    label: 'Vid besök hos patienten, vilka åtgärder är genomförda?', options: A_FALL,
    allowNone: true,
  },
  F7: {
    id: 'F7', module: 'fall', tag: 'Bedömning', type: 'single',
    label: 'Stämmer åtgärderna hos patienten med åtgärderna i vårdplanen?', options: STAMMER,
  },
  F8: {
    id: 'F8', module: 'fall', tag: 'Hos patienten', type: 'single',
    label: 'Är du rädd för att ramla när du är uppe och rör dig på avdelningen?',
    options: PATIENTSVAR,
  },
  F9: {
    id: 'F9', module: 'fall', tag: 'Fritext', type: 'text',
    label: 'Övriga kommentarer och observationer, fall', options: [],
  },

  M1: {
    id: 'M1', module: 'mun', tag: 'Journal', type: 'single',
    label: 'Är riskbedömning gjord enligt riktlinjer?', options: JA_NEJ,
  },
  M2: {
    id: 'M2', module: 'mun', tag: 'Journal', type: 'single',
    label: 'Hade patienten någon risk?', options: JA_NEJ,
    showIf: { id: 'M1', equals: 'ja' },
  },
  M3: {
    id: 'M3', module: 'mun', tag: 'Journal', type: 'single',
    label: 'Är en vårdplan upprättad?', options: JA_NEJ,
    showIf: { id: 'M2', equals: 'ja' },
  },
  M4: {
    id: 'M4', module: 'mun', tag: 'Journal', type: 'multi',
    label: 'Vilka åtgärder är insatta enligt journalen?', options: A_MUN,
    showIf: { id: 'M3', equals: 'ja' }, allowNone: true,
  },
  M5: {
    id: 'M5', module: 'mun', tag: 'Hos patienten', type: 'multi',
    label: 'Vid besök hos patienten, vilka åtgärder är genomförda?',
    options: [...A_MUN, { id: 'annat', label: 'Annat', hasText: true }],
    allowNone: true,
  },
  M6: {
    id: 'M6', module: 'mun', tag: 'Bedömning', type: 'single',
    label: 'Stämmer åtgärderna hos patienten med åtgärderna i vårdplanen?', options: STAMMER,
  },
  M7: {
    id: 'M7', module: 'mun', tag: 'Hos patienten', type: 'single',
    label: 'Patientens mun är utan anmärkning vid inspektion', options: JA_NEJ,
  },
  M8: {
    id: 'M8', module: 'mun', tag: 'Hos patienten', type: 'single',
    label: 'Har du fått borsta tänderna under vårdtiden?', options: PATIENTSVAR,
  },
  M9: {
    id: 'M9', module: 'mun', tag: 'Fritext', type: 'text',
    label: 'Övriga kommentarer och observationer, ohälsa i munnen', options: [],
  },

  I1: {
    id: 'I1', module: 'infart', tag: 'Hos patienten', type: 'single',
    label: 'Har patienten CVK eller CDK eller subkutan venport med nål i?', options: JA_NEJ,
  },
  I2: {
    id: 'I2', module: 'infart', tag: 'Journal', type: 'single',
    label: 'Är daglig inspektion av infarten dokumenterad?', options: JA_NEJ,
    showIf: { id: 'I1', equals: 'ja' },
  },
  I3: {
    id: 'I3', module: 'infart', tag: 'Journal', type: 'single',
    label: 'Är omläggning enligt rutin av infarten dokumenterad?', options: JA_NEJ,
    showIf: { id: 'I1', equals: 'ja' },
  },
  I4: {
    id: 'I4', module: 'infart', tag: 'Hos patienten', type: 'multi',
    label: 'Är infarten utan anmärkning vid klinisk inspektion?', options: A_CENTRAL,
    showIf: { id: 'I1', equals: 'ja' },
  },
  I5: {
    id: 'I5', module: 'infart', tag: 'Hos patienten', type: 'single',
    label: 'Har patienten perifer venkateter (PVK)?', options: JA_NEJ,
  },
  I6: {
    id: 'I6', module: 'infart', tag: 'Hos patienten', type: 'single',
    label: 'Antal PVK', options: [opt('1', '1'), opt('2', '2'), opt('3', '3')],
    showIf: { id: 'I5', equals: 'ja' },
  },
  I7: {
    id: 'I7', module: 'infart', tag: 'Fritext', type: 'text',
    label: 'Övriga kommentarer och observationer, infarter', options: [],
  },

  // PVK-blocket, upprepas per PVK. showIf avser samma PVK.
  P1: {
    id: 'P1', module: 'infart', tag: 'Journal', type: 'single',
    label: 'Finns datum för insättning i journaltabell?', options: JA_NEJ,
  },
  P2: {
    id: 'P2', module: 'infart', tag: 'Journal', type: 'single',
    label: 'Är daglig inspektion av infarten dokumenterad?', options: JA_NEJ,
  },
  P3: {
    id: 'P3', module: 'infart', tag: 'Journal', type: 'single',
    label: 'Har infarten suttit längre än 72 h?', options: JA_NEJ,
  },
  P4: {
    id: 'P4', module: 'infart', tag: 'Fritext', type: 'text',
    label: 'Kommentar', options: [],
  },
  P5: {
    id: 'P5', module: 'infart', tag: 'Hos patienten', type: 'single',
    label: 'Är PVK utan anmärkning utvändigt vid klinisk inspektion?',
    options: [...JA_NEJ, opt('borttagen', 'PVK borttagen')],
  },
  P6: {
    id: 'P6', module: 'infart', tag: 'Hos patienten', type: 'multi',
    label: 'Anmärkningar utvändigt vid klinisk inspektion', options: A_PVK,
    showIf: { id: 'P5', equals: 'nej' }, allowNone: true,
  },
  P7: {
    id: 'P7', module: 'infart', tag: 'Fritext', type: 'text',
    label: 'Kommentar efter inspektion', options: [],
  },
};

export const MODULES: ModuleDef[] = [
  { id: 'fall', label: 'Fall' },
  { id: 'mun', label: 'Ohälsa i munnen' },
  { id: 'infart', label: 'Infarter' },
];

export const DEFAULT_CATALOG: Catalog = {
  schema: 'ppm-catalog/1',
  version: 1,
  modules: MODULES,
  questions: QUESTIONS,
  moduleQuestionIds: {
    fall: ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9'],
    mun: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9'],
    infart: ['I1', 'I2', 'I3', 'I4', 'I5', 'I6', 'I7'],
  },
  pvkQuestionIds: ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'],
};

let activeCatalog: Catalog = DEFAULT_CATALOG;

export function getCatalog(): Catalog {
  return activeCatalog;
}

export function setActiveCatalog(next: Catalog): void {
  activeCatalog = next;
}

export const SJUKHUS: string[] = [
  'Sjukhus A',
  'Sjukhus B',
  'Sjukhus C',
];

export const ENHETER: { grupp: 'Kirurgi' | 'Medicin' | 'Psykiatri'; namn: string[] }[] = [
  { grupp: 'Kirurgi', namn: ['Kirurgisk vårdavdelning'] },
  { grupp: 'Medicin', namn: ['Medicinsk vårdenhet'] },
  { grupp: 'Psykiatri', namn: ['Psykiatrisk vårdenhet'] },
];
