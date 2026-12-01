import { download, toJson } from '../domain/transfer';
import type { AppData } from '../domain/types';
import { SECONDARY_BUTTON } from './styles';

interface LostNoticeProps {
  lost: AppData;
  onDismiss?(): void;
}

export function LostNotice({ lost, onDismiss }: LostNoticeProps) {
  const names = lost.patienter.map(p => `Patient ${p.nummer}`).join(', ');
  return (
    <div role="alert" className="no-print mb-4 rounded-lg border border-rose-800 bg-rose-50 px-4 py-3 text-sm text-rose-950">
      <p className="font-semibold">Osparade ändringar kunde inte behållas: {names}.</p>
      <p className="mt-1">
        Patienten finns inte längre i lagringen. Ladda ner svaren om du vill ha kvar dem. De finns bara
        kvar så länge fliken är öppen.
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => download(toJson(lost), 'ppm-forlorade-andringar.json', 'application/json')}
          className={SECONDARY_BUTTON}
        >
          Ladda ner svaren
        </button>
        {onDismiss && (
          <button type="button" onClick={onDismiss} className={SECONDARY_BUTTON}>
            Ta bort meddelandet och svaren
          </button>
        )}
      </div>
    </div>
  );
}
