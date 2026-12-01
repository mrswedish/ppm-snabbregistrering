import { useCallback, useState } from 'react';
import { download, toJson } from '../domain/transfer';
import type { AppData } from '../domain/types';
import { AccessibleModal } from './AccessibleModal';
import { LostNotice } from './LostNotice';
import { DANGER_BUTTON, DANGER_OUTLINE_BUTTON, PAGE_HEADING, SECONDARY_BUTTON } from './styles';

interface LoadErrorViewProps {
  raw: string;
  error: string;
  /** Datan med de ändringar som inte har kunnat sparas, eller null. */
  unsaved: AppData | null;
  lost: AppData | null;
  /** Ger false om den tomma datan inte gick att spara. */
  onReset(): boolean;
}

export function LoadErrorView({ raw, error, unsaved, lost, onReset }: LoadErrorViewProps) {
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);
  const closeDialog = useCallback(() => setConfirming(false), []);

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10">
      {lost && <LostNotice lost={lost} />}
      <div className="rounded-xl border border-rose-800 bg-white p-6">
        <h1 className={PAGE_HEADING}>Sparade data kan inte läsas</h1>
        <p role="alert" className="mt-3 font-medium text-rose-900">{error}</p>
        <p className="mt-3 text-sm text-slate-800">
          Inget har ändrats i lagringen. Ladda ner innehållet innan du börjar om, så att det inte går förlorat.
        </p>
        {unsaved && (
          <div role="alert" className="mt-4 rounded-lg border border-amber-800 bg-amber-50 px-4 py-3 text-sm text-amber-950">
            <p className="font-semibold">Det finns ändringar som inte är sparade.</p>
            <p className="mt-1">
              Stäng inte fliken och ladda inte om sidan. Appen försöker behålla ändringarna om du börjar om.
              Ändringar i patienter som bara fanns i det gamla innehållet går då förlorade. Ladda därför ner
              de osparade ändringarna först.
            </p>
            <button
              type="button"
              onClick={() => download(toJson(unsaved), 'ppm-osparade-andringar.json', 'application/json')}
              className={`${SECONDARY_BUTTON} mt-3`}
            >
              Ladda ner osparade ändringar
            </button>
          </div>
        )}
        <div className="mt-6 flex flex-wrap gap-3">
          {raw !== '' && (
            <button
              type="button"
              onClick={() => download(raw, 'ppm-olasligt-innehall.json', 'application/json')}
              className={SECONDARY_BUTTON}
            >
              Ladda ner innehållet
            </button>
          )}
          <button type="button" onClick={() => setConfirming(true)} className={DANGER_OUTLINE_BUTTON}>
            Börja om
          </button>
        </div>
        {failed && (
          <p role="alert" className="mt-4 text-sm font-medium text-rose-900">
            Det gick inte att börja om. Webbläsarens lagring går inte att skriva till.
          </p>
        )}
      </div>

      <AccessibleModal
        isOpen={confirming}
        title="Börja om med tom lagring?"
        description={unsaved
          ? 'Det sparade innehållet tas bort och ersätts med en tom mätning. Det går inte att ångra. Appen försöker behålla de osparade ändringarna, men ändringar i patienter som bara fanns i det gamla innehållet går förlorade.'
          : 'Det sparade innehållet tas bort och ersätts med en tom mätning. Det går inte att ångra.'}
        onClose={closeDialog}
      >
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={closeDialog} className={SECONDARY_BUTTON}>
            Avbryt
          </button>
          <button
            type="button"
            onClick={() => {
              closeDialog();
              setFailed(!onReset());
            }}
            className={DANGER_BUTTON}
          >
            Ja, ta bort och börja om
          </button>
        </div>
      </AccessibleModal>
    </main>
  );
}
