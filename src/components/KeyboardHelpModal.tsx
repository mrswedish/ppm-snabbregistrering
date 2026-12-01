import { useEffect, useRef } from 'react';
import { Keyboard, X } from 'lucide-react';
import { SECONDARY_BUTTON } from './styles';

interface KeyboardHelpModalProps {
  open: boolean;
  onClose(): void;
}

const FLOW_SHORTCUTS: { keys: string[]; description: string }[] = [
  { keys: ['1', '–', '9'], description: 'Välj svarsalternativ med siffror. På envalsfrågor hoppar appen direkt till nästa fråga.' },
  { keys: ['Enter'], description: 'Bekräfta och gå vidare (flervalsfrågor, fritext, granskning och "Nästa patient").' },
  { keys: ['Backspace'], description: 'Gå tillbaka ett steg till föregående fråga för att ändra ett svar.' },
  { keys: ['Tab'], description: 'Flytta fokus till nästa knapp eller fält (Skift + Tab går bakåt).' },
];

const NAV_SHORTCUTS: { keys: string[]; description: string }[] = [
  { keys: ['N'], description: 'Starta en ny registrering direkt (fungerar från alla vyer).' },
  { keys: ['←', '→'], description: 'Byt flik i toppmenyn när fokus står på en flik.' },
  { keys: ['?'], description: 'Öppna eller stäng den här tangentbordsguiden.' },
  { keys: ['Esc'], description: 'Stäng öppna dialogrutor eller snabbväljare i banderollen.' },
];

function KeyCap({ label }: { label: string }) {
  if (label === '–') {
    return <span className="px-0.5 text-xs font-semibold text-slate-700">–</span>;
  }
  return (
    <kbd className="inline-flex min-w-[28px] items-center justify-center rounded-md border border-slate-400 bg-slate-100 px-2 py-1 font-mono text-xs font-bold text-slate-950 shadow-[0_1px_0_0_rgba(15,23,42,0.15)]">
      {label}
    </kbd>
  );
}

export function KeyboardHelpModal({ open, onClose }: KeyboardHelpModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();

    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="keyboard-help-title"
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-300 bg-white p-6 shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-800">
              <Keyboard className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id="keyboard-help-title" className="font-display text-xl font-bold text-slate-950">
                Snabbregistrering med tangentbordet
              </h2>
              <p className="text-sm text-slate-700">
                Du kan registrera hela patienter utan att använda musen.
              </p>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Stäng hjälpguide"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-400 bg-white text-slate-800 hover:bg-slate-100 hover:text-slate-950"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 space-y-6">
          <div className="rounded-xl border border-teal-800/20 bg-teal-50/70 p-4">
            <p className="text-xs font-bold uppercase tracking-wider text-teal-900">
              10-sekundersflöde per patient
            </p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-teal-950">
              <li>Tryck <KeyCap label="N" /> eller klicka på <strong>+ Ny registrering</strong> i banderollen för att börja.</li>
              <li>Svara på varje fråga med siffertangenterna <KeyCap label="1" />–<KeyCap label="9" /> (envalsfrågor går vidare automatiskt).</li>
              <li>Tryck <KeyCap label="Backspace" /> om du råkade trycka fel och vill backa ett steg.</li>
              <li>Vid granskningen trycker du <KeyCap label="Enter" /> för att spara, och <KeyCap label="Enter" /> igen för nästa patient.</li>
            </ol>
          </div>

          <section aria-labelledby="help-flow-heading" className="space-y-2.5">
            <h3 id="help-flow-heading" className="text-sm font-bold uppercase tracking-wider text-slate-700">
              Under registrering (frågeflödet)
            </h3>
            <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200">
              {FLOW_SHORTCUTS.map((item, idx) => (
                <li key={idx} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:flex-nowrap">
                  <span className="flex w-28 shrink-0 items-center gap-1">
                    {item.keys.map((k, i) => <KeyCap key={i} label={k} />)}
                  </span>
                  <span className="text-sm text-slate-800">{item.description}</span>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="help-nav-heading" className="space-y-2.5">
            <h3 id="help-nav-heading" className="text-sm font-bold uppercase tracking-wider text-slate-700">
              Allmän navigering
            </h3>
            <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200">
              {NAV_SHORTCUTS.map((item, idx) => (
                <li key={idx} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:flex-nowrap">
                  <span className="flex w-28 shrink-0 items-center gap-1">
                    {item.keys.map((k, i) => <KeyCap key={i} label={k} />)}
                  </span>
                  <span className="text-sm text-slate-800">{item.description}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="mt-6 flex justify-end border-t border-slate-200 pt-4">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            Stäng (Esc)
          </button>
        </div>
      </div>
    </div>
  );
}
