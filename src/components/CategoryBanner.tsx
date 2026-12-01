// Sidopanel och övergångsmarkering för mätområde (Fall / Mun / Infarter) och kategori
// (Journal / Hos patienten / Bedömning / Fritext) med enkla SVG-illustrationer.
import { Calendar, Check, PauseCircle } from 'lucide-react';
import { getCatalog, type Question } from '../domain/catalog';
import type { Step } from '../domain/flow';
import type { ModuleId } from '../domain/types';

type Tag = Question['tag'];

const TAG_META: Record<Tag, {
  title: string;
  subtitle: string;
  banner: string;
  badge: string;
  accent: string;
  pill: string;
}> = {
  Journal: {
    title: 'Journalgranskning',
    subtitle: 'Kontrollera uppgiften i patientjournalen',
    banner: 'border-sky-700/35 bg-sky-50 text-sky-950',
    badge: 'bg-sky-800 text-white',
    accent: 'border-l-sky-700',
    pill: 'bg-sky-100 text-sky-950 ring-sky-700/30',
  },
  'Hos patienten': {
    title: 'Hos patienten',
    subtitle: 'Kontrollera och fråga på plats hos patienten',
    banner: 'border-teal-700/35 bg-teal-50 text-teal-950',
    badge: 'bg-teal-800 text-white',
    accent: 'border-l-teal-700',
    pill: 'bg-teal-100 text-teal-950 ring-teal-700/30',
  },
  Bedömning: {
    title: 'Bedömning',
    subtitle: 'Jämför vårdplan med genomförda åtgärder',
    banner: 'border-violet-700/35 bg-violet-50 text-violet-950',
    badge: 'bg-violet-800 text-white',
    accent: 'border-l-violet-700',
    pill: 'bg-violet-100 text-violet-950 ring-violet-700/30',
  },
  Fritext: {
    title: 'Kommentar (valfri)',
    subtitle: 'Anteckna avidentifierade observationer vid behov',
    banner: 'border-slate-400 bg-slate-100 text-slate-950',
    badge: 'bg-slate-700 text-white',
    accent: 'border-l-slate-500',
    pill: 'bg-slate-200 text-slate-900 ring-slate-500/30',
  },
};

const BUILTIN_MODULE_STYLE: Record<string, { badge: string; banner: string; dot: string }> = {
  fall: {
    badge: 'bg-amber-800 text-white',
    banner: 'border-amber-700/45 bg-amber-50 text-amber-950',
    dot: 'bg-amber-700',
  },
  mun: {
    badge: 'bg-indigo-800 text-white',
    banner: 'border-indigo-700/45 bg-indigo-50 text-indigo-950',
    dot: 'bg-indigo-700',
  },
  infart: {
    badge: 'bg-emerald-800 text-white',
    banner: 'border-emerald-700/45 bg-emerald-50 text-emerald-950',
    dot: 'bg-emerald-700',
  },
};

const CUSTOM_PALETTE = [
  { badge: 'bg-rose-800 text-white', banner: 'border-rose-700/45 bg-rose-50 text-rose-950', dot: 'bg-rose-700' },
  { badge: 'bg-cyan-800 text-white', banner: 'border-cyan-700/45 bg-cyan-50 text-cyan-950', dot: 'bg-cyan-700' },
  { badge: 'bg-fuchsia-800 text-white', banner: 'border-fuchsia-700/45 bg-fuchsia-50 text-fuchsia-950', dot: 'bg-fuchsia-700' },
];

export function moduleStyle(id: ModuleId): { badge: string; banner: string; dot: string } {
  if (BUILTIN_MODULE_STYLE[id]) return BUILTIN_MODULE_STYLE[id];
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return CUSTOM_PALETTE[hash % CUSTOM_PALETTE.length];
}

export function categoryAccentClass(tag: Tag): string {
  return TAG_META[tag].accent;
}

interface ProgressSidebarProps {
  step: Step;
  steps: Step[];
  index: number;
  pvkTotal: number;
  onPause?(): void;
}

/** Högerspaltens kort: visas bara när flera mätområden är valda eller vid paus mellan Journal och Hos patienten. */
export function ProgressSidebarCard({ step, steps, index, onPause }: ProgressSidebarProps) {
  const { question } = step;

  // Unika mätområden i patientens flöde, i ordning.
  const activeModules: ModuleId[] = [];
  for (const s of steps) {
    if (!activeModules.includes(s.question.module)) activeModules.push(s.question.module);
  }
  const currentModuleIdx = activeModules.indexOf(question.module);
  const moduleSteps = steps.filter(s => s.question.module === question.module);
  const stepInModule = moduleSteps.findIndex(s => s.key === step.key) + 1;

  const prevStep = index > 0 ? steps[index - 1] : undefined;
  const switchedToBedside = prevStep?.question.tag === 'Journal' && question.tag === 'Hos patienten';

  if (activeModules.length <= 1 && !(switchedToBedside && onPause)) return null;

  return (
    <div className="space-y-4 rounded-xl border border-slate-300 bg-white p-4">
      {activeModules.length > 1 && (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold tracking-wide text-slate-600 uppercase">Mätområden i ordning</p>
          <ol className="space-y-1.5" aria-label="Mätområden">
            {activeModules.map((modId, i) => {
              const modLabel = getCatalog().modules.find(m => m.id === modId)?.label ?? modId;
              const isCurrent = modId === question.module;
              const isDone = i < currentModuleIdx;
              const style = moduleStyle(modId);
              return (
                <li
                  key={modId}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                    isCurrent
                      ? `${style.banner} ring-1 ring-inset ring-current/20`
                      : isDone
                        ? 'border-slate-200 bg-slate-50 text-slate-700'
                        : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    {isDone ? (
                      <Check className="h-3.5 w-3.5 text-teal-800" aria-hidden="true" />
                    ) : (
                      <span className={`h-2.5 w-2.5 rounded-full ${isCurrent ? style.dot : 'bg-slate-300'}`} aria-hidden="true" />
                    )}
                    {modLabel}
                  </span>
                  <span className="tabular-nums opacity-80">
                    {isCurrent ? `${stepInModule}/${moduleSteps.length}` : isDone ? 'Klar' : 'Nästa'}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {switchedToBedside && onPause && (
        <button
          type="button"
          onClick={onPause}
          className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border border-teal-800/40 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-950 hover:bg-teal-100"
        >
          <PauseCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          Pausa för patientbesök
        </button>
      )}
    </div>
  );
}

/** Slimmad toppremsa i frågekortet som visar område, kategori, mätmånad och markerar byten. */
export function QuestionContextStrip({
  step, steps, index, pvkTotal, period,
}: Omit<ProgressSidebarProps, 'onPause'> & { period?: string }) {
  const { question } = step;
  const catalogModules = getCatalog().modules;
  const modLabel = catalogModules.find(m => m.id === question.module)?.label ?? question.module;
  const modStyle = moduleStyle(question.module);
  const tagMeta = TAG_META[question.tag];
  const prevStep = index > 0 ? steps[index - 1] : undefined;
  const moduleChanged = prevStep !== undefined && prevStep.question.module !== question.module;
  const prevModLabel = prevStep ? catalogModules.find(m => m.id === prevStep.question.module)?.label ?? prevStep.question.module : '';
  const tagChanged = prevStep !== undefined && !moduleChanged && prevStep.question.tag !== question.tag;

  return (
    <div className="space-y-2">
      {moduleChanged && (
        <div
          role="status"
          className={`flex flex-wrap items-center gap-2 rounded-lg border-2 px-3.5 py-2 text-sm font-semibold ${modStyle.banner}`}
        >
          <span className={`rounded px-2 py-0.5 text-xs ${modStyle.badge}`}>Nytt mätområde</span>
          <span>Nu går vi vidare från {prevModLabel} till <strong>{modLabel}</strong></span>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-md px-2.5 py-1 ${modStyle.badge}`}>{modLabel}</span>
          <span className={`rounded-md px-2.5 py-1 ring-1 ${tagMeta.pill}`}>{tagMeta.title}</span>
          {step.pvk && (
            <span className="rounded-md bg-teal-50 px-2.5 py-1 text-teal-950 ring-1 ring-teal-800/40">
              PVK {step.pvk} av {pvkTotal}
            </span>
          )}
          {tagChanged && (
            <span className="rounded-md bg-slate-900 px-2 py-1 text-white">
              Ny kategori: {question.tag}
            </span>
          )}
        </div>
        {period && (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-900">
            <Calendar className="h-3.5 w-3.5 text-slate-700" aria-hidden="true" />
            <span>Mätmånad:</span>
            <span className="capitalize">{period}</span>
          </span>
        )}
      </div>
    </div>
  );
}
