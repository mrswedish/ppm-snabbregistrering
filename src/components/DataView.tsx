import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle, CheckCircle2, Database, Download, FileSpreadsheet, FileUp, Trash2,
} from 'lucide-react';
import {
  clearChange, exportedChange, mergeChange, removeDemoChange, replaceChange,
} from '../domain/dataChanges';
import { countDemo, createDemoData, isDemo } from '../domain/demo';
import type { Change, StoreState } from '../domain/store';
import { download, fileName, fromJson, toCsv, toJson } from '../domain/transfer';
import type { AppData } from '../domain/types';
import { AccessibleModal } from './AccessibleModal';
import { DemoWarning } from './DemoWarning';
import { mergeMessage } from './format';
import {
  DANGER_BUTTON, DANGER_OUTLINE_BUTTON, PAGE_HEADING, PRIMARY_BUTTON, SECONDARY_BUTTON,
} from './styles';

interface DataViewProps {
  data: AppData;
  update(change: Change): StoreState;
  /** Läser om lagringen och lägger på det som ännu inte har kunnat sparas. */
  refresh(): StoreState;
}

type Dialog =
  | { kind: 'import'; incoming: AppData }
  | { kind: 'replace'; incoming: AppData }
  | { kind: 'demo' }
  | { kind: 'removeDemo' }
  | { kind: 'clear' };

type Message = { type: 'success' | 'error'; text: string };

const CARD = 'rounded-xl border border-slate-300 bg-white p-5 sm:p-6';
const HEADING = 'text-lg font-semibold text-slate-950';
const DISABLED = 'disabled:cursor-not-allowed disabled:border-slate-300 disabled:bg-slate-100 disabled:text-slate-600';

const patients = (n: number) => `${n} ${n === 1 ? 'patient' : 'patienter'}`;
const demoPatients = (n: number) => `${n} ${n === 1 ? 'övningspatient' : 'övningspatienter'}`;
const today = () => new Date().toLocaleDateString('sv-SE');
const failed: Message = { type: 'error', text: 'Det gick inte. Ingenting har ändrats.' };

export function DataView({ data, update, refresh }: DataViewProps) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const messageRegion = useRef<HTMLDivElement>(null);
  // Stabil referens, annars flyttar dialogen fokus vid varje omritning.
  const closeDialog = useCallback(() => setDialog(null), []);
  const count = data.patienter.length;
  const unexported = data.andringarSedanExport;
  const demoHere = countDemo(data.patienter);
  const currentIds = () => data.patienter.map(p => p.id);

  // Knappen som öppnade en dialog kan ha blivit inaktiv. Fokus flyttas till resultatet.
  const focusMessage = useRef(false);
  useEffect(() => {
    if (!focusMessage.current) return;
    focusMessage.current = false;
    messageRegion.current?.focus();
  });
  const finish = (result: Message) => {
    focusMessage.current = true;
    setDialog(null);
    setMessage(result);
  };

  const exportFile = (ext: 'json' | 'csv') => {
    // Filen ska ha det senaste, även ändringar som ännu inte har kunnat sparas.
    const latest = refresh();
    if ('error' in latest) return;
    const snapshot = latest.data;
    try {
      if (ext === 'json') {
        download(toJson(snapshot), fileName(ext, today()), 'application/json');
      } else {
        download(toCsv(snapshot.patienter), fileName(ext, today()), 'text/csv;charset=utf-8');
      }
    } catch {
      setMessage({ type: 'error', text: 'Filen kunde inte skapas.' });
      return;
    }
    if (ext === 'json') update(exportedChange(snapshot, new Date().toISOString()));
    setMessage({
      type: 'success',
      text: `${ext.toUpperCase()}-filen med ${patients(snapshot.patienter.length)} har skickats till `
        + 'webbläsarens nedladdningar. Kontrollera att filen finns där.',
    });
  };

  const readFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setMessage(null);
    let result: ReturnType<typeof fromJson>;
    try {
      result = fromJson(await file.text());
    } catch {
      result = { ok: false, error: 'Filen gick inte att läsa.' };
    } finally {
      // Samma fil ska gå att välja igen.
      input.value = '';
    }
    if ('error' in result) {
      setMessage({ type: 'error', text: `Importen avbröts. ${result.error} Ingenting har ändrats.` });
    } else {
      setDialog({ kind: 'import', incoming: result.data });
    }
  };

  const merge = (incoming: AppData) => {
    const merging = mergeChange(incoming);
    const next = update(merging.change);
    const result = merging.result();
    if ('error' in next || !result) return finish(failed);
    finish({ type: 'success', text: mergeMessage(result) });
  };

  /** Byter ut patienterna mot nya. Returnerar antalet borttagna, eller null om det inte gick. */
  const replaceWith = (incoming: AppData): number | null => {
    const confirmed = currentIds();
    const next = update(replaceChange(incoming, confirmed));
    if ('error' in next) return null;
    const now = new Set(next.data.patienter.map(p => p.id));
    const expected = new Set(incoming.patienter.map(p => p.id));
    const done = [...expected].every(id => now.has(id))
      && confirmed.every(id => expected.has(id) || !now.has(id));
    return done ? confirmed.length : null;
  };

  const replace = (incoming: AppData) => {
    const removed = replaceWith(incoming);
    finish(removed === null ? failed : {
      type: 'success',
      text: `Datan har ersatts. Tidigare patienter: ${removed}. Inlästa ur filen: ${incoming.patienter.length}.`,
    });
  };

  const loadDemo = () => {
    const demo = createDemoData();
    finish(replaceWith(demo) === null ? failed : {
      type: 'success',
      text: `Övningsdata med ${patients(demo.patienter.length)} har laddats.`,
    });
  };

  const clearAll = () => {
    const confirmed = currentIds();
    const next = update(clearChange(confirmed));
    const done = !('error' in next) && !next.data.patienter.some(p => confirmed.includes(p.id));
    finish(done ? { type: 'success', text: `Rensningen är klar. Borttagna: ${confirmed.length}.` } : failed);
  };

  const removeDemo = () => {
    const confirmed = data.patienter.filter(isDemo).map(p => p.id);
    const next = update(removeDemoChange(confirmed));
    const done = !('error' in next) && !next.data.patienter.some(p => confirmed.includes(p.id));
    finish(done
      ? { type: 'success', text: `Övningsdatan är borttagen. Borttagna: ${confirmed.length}.` }
      : failed);
  };

  const notExported = unexported > 0 && count > 0
    ? ` Ändringar som inte finns i någon JSON-backup: ${unexported}.`
    : '';
  const incomingCount = dialog && 'incoming' in dialog ? dialog.incoming.patienter.length : 0;
  const demoInFile = dialog && 'incoming' in dialog ? countDemo(dialog.incoming.patienter) : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 tabIndex={-1} className={PAGE_HEADING}>Data</h1>
        <p className="mt-1 text-sm text-slate-800">
          Allt sparas bara i den här webbläsaren. Spara en JSON-backup efter varje mätning.
        </p>
      </div>

      <div ref={messageRegion} tabIndex={-1} aria-live="polite" aria-atomic="true">
        {message && (
          <div
            className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-sm font-medium ${
              message.type === 'error'
                ? 'border-rose-800 bg-rose-50 text-rose-950'
                : 'border-teal-800 bg-teal-50 text-teal-950'
            }`}
          >
            {message.type === 'error' ? (
              <AlertTriangle className="h-5 w-5 shrink-0 text-rose-800" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-teal-800" aria-hidden="true" />
            )}
            <p>{message.text}</p>
          </div>
        )}
      </div>

      <section aria-labelledby="backup-heading" className={CARD}>
        <h2 id="backup-heading" className={HEADING}>Säkerhetskopiering</h2>
        <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Fact term="Patienter" value={String(count)} />
          <Fact term="Ändringar sedan JSON-export" value={String(unexported)} />
          <Fact
            term="Senaste JSON-export"
            value={data.senasteExport
              ? new Date(data.senasteExport).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' })
              : 'Ingen ännu'}
          />
        </dl>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section aria-labelledby="export-heading" className={CARD}>
          <h2 id="export-heading" className={HEADING}>Exportera</h2>
          <p className="mt-1 text-sm text-slate-700">
            JSON går att läsa in igen. Så samlas data från flera datorer: exportera på varje dator och
            slå ihop på en. CSV är för analys i svensk Excel och går inte att läsa in.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button" onClick={() => exportFile('json')} disabled={count === 0} className={`${PRIMARY_BUTTON} ${DISABLED}`}>
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              Ladda ner JSON-backup
            </button>
            <button type="button" onClick={() => exportFile('csv')} disabled={count === 0} className={`${SECONDARY_BUTTON} ${DISABLED}`}>
              <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
              Ladda ner CSV
            </button>
          </div>
        </section>

        <section aria-labelledby="import-heading" className={CARD}>
          <h2 id="import-heading" className={HEADING}>Importera</h2>
          <p className="mt-1 text-sm text-slate-700">
            Läs in en JSON-backup. Du väljer sedan om den ska slås ihop med eller ersätta det som finns här.
          </p>
          <div className="mt-5">
            <input ref={fileInput} type="file" accept=".json,application/json" onChange={readFile} className="hidden" />
            <button type="button" onClick={() => fileInput.current?.click()} className={SECONDARY_BUTTON}>
              <FileUp className="h-4 w-4 shrink-0" aria-hidden="true" />
              Välj JSON-fil
            </button>
          </div>
        </section>

        <section aria-labelledby="tools-heading" className={CARD}>
          <h2 id="tools-heading" className={HEADING}>Övningsdata och rensning</h2>
          <p className="mt-1 text-sm text-slate-700">
            Övningsdatan är påhittad och ersätter de patienter som finns här. Blanda den inte med riktiga mätningar.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => (count > 0 ? setDialog({ kind: 'demo' }) : loadDemo())}
              className={SECONDARY_BUTTON}
            >
              <Database className="h-4 w-4 shrink-0" aria-hidden="true" />
              Ladda övningsdata
            </button>
            {demoHere > 0 && (
              <button type="button" onClick={() => setDialog({ kind: 'removeDemo' })} className={DANGER_OUTLINE_BUTTON}>
                <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                Ta bort övningsdata
              </button>
            )}
            <button
              type="button"
              onClick={() => setDialog({ kind: 'clear' })}
              disabled={count === 0}
              className={`${DANGER_OUTLINE_BUTTON} ${DISABLED}`}
            >
              <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              Rensa alla patienter
            </button>
          </div>
        </section>
      </div>

      <AccessibleModal
        isOpen={dialog?.kind === 'import'}
        title="Importera JSON-fil"
        description={`Filen innehåller ${patients(incomingCount)}. Här finns ${patients(count)}.`}
        onClose={closeDialog}
      >
        {(demoInFile > 0 || demoHere > 0) && (
          <div role="alert" className="mb-4">
            <DemoWarning>
              Övningsdata finns med. Påhittade övningspatienter i filen: {demoInFile}. Här: {demoHere}.
              Blanda dem inte med riktiga mätningar.
            </DemoWarning>
          </div>
        )}
        <p className="text-sm text-slate-800">
          Slå ihop lägger till nya patienter. Finns samma patient på båda ställena gäller den senast
          ändrade versionen. Ersätt tar bort det som finns här.
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button type="button" onClick={closeDialog} className={SECONDARY_BUTTON}>Avbryt</button>
          <button
            type="button"
            onClick={() => {
              if (dialog?.kind !== 'import') return;
              if (count > 0) setDialog({ kind: 'replace', incoming: dialog.incoming });
              else replace(dialog.incoming);
            }}
            className={DANGER_OUTLINE_BUTTON}
          >
            Ersätt
          </button>
          <button
            type="button"
            onClick={() => dialog?.kind === 'import' && merge(dialog.incoming)}
            className={PRIMARY_BUTTON}
          >
            Slå ihop
          </button>
        </div>
      </AccessibleModal>

      <Confirm
        isOpen={dialog?.kind === 'replace'}
        title={`Ersätta ${patients(count)}?`}
        description={`${patients(count)} i den här webbläsaren tas bort och ersätts med ${patients(incomingCount)} ur filen. Det går inte att ångra.${notExported}`}
        action="Ja, ersätt"
        onConfirm={() => dialog?.kind === 'replace' && replace(dialog.incoming)}
        onClose={closeDialog}
      />
      <Confirm
        isOpen={dialog?.kind === 'demo'}
        title={`Ersätta ${patients(count)} med övningsdata?`}
        description={`${patients(count)} i den här webbläsaren tas bort. Det går inte att ångra.${notExported}`}
        action="Ja, ladda övningsdata"
        onConfirm={loadDemo}
        onClose={closeDialog}
      />
      <Confirm
        isOpen={dialog?.kind === 'removeDemo'}
        title={`Ta bort ${demoPatients(demoHere)}?`}
        description={`${demoPatients(demoHere)} tas bort. Övriga ${patients(count - demoHere)} behålls. Det går inte att ångra.`}
        action="Ja, ta bort övningsdata"
        onConfirm={removeDemo}
        onClose={closeDialog}
      />
      <Confirm
        isOpen={dialog?.kind === 'clear'}
        title={`Rensa ${patients(count)}?`}
        description={`${patients(count)} tas bort ur den här webbläsaren. Inställningarna behålls. Det går inte att ångra.${notExported}`}
        action="Ja, rensa"
        onConfirm={clearAll}
        onClose={closeDialog}
      />
    </div>
  );
}

function Fact({ term, value }: { term: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
      <dt className="text-sm font-medium text-slate-700">{term}</dt>
      <dd className="mt-1 text-lg font-bold text-slate-950 tabular-nums">{value}</dd>
    </div>
  );
}

interface ConfirmProps {
  isOpen: boolean;
  title: string;
  description: string;
  action: string;
  onConfirm(): void;
  onClose(): void;
}

function Confirm({ isOpen, title, description, action, onConfirm, onClose }: ConfirmProps) {
  return (
    <AccessibleModal isOpen={isOpen} title={title} description={description} onClose={onClose}>
      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>Avbryt</button>
        <button type="button" onClick={onConfirm} className={DANGER_BUTTON}>{action}</button>
      </div>
    </AccessibleModal>
  );
}
