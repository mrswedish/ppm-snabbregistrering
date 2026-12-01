// En fråga i taget. Varje klick och tangent går genom acceptsInput, så att ett dubbeltryck eller en
// nedhållen tangent inte besvarar nästa fråga. Komponenten monteras om för varje steg.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronDown, SkipForward } from 'lucide-react';
import type { Option } from '../domain/catalog';
import { normalizeAnswer } from '../domain/edits';
import { isAnswered, type Step } from '../domain/flow';
import { acceptsInput, keyToOptionIndex } from '../domain/input';
import type { Answer, Answers, StepKey } from '../domain/types';
import { validateNoPersonalData } from '../utils/gdpr';
import { AccessibleModal } from './AccessibleModal';
import { QuestionContextStrip, categoryAccentClass } from './CategoryBanner';
import { answerText, skipQuestion } from './format';
import { DANGER_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON } from './styles';

/** Det som står i frågan men inte är sparat, när användaren lämnar den på annat sätt än Nästa. */
export type Draft = { kind: 'none' } | { kind: 'answer'; answer: Answer } | { kind: 'blocked' };

export const PRIVACY_HINT = 'Skriv aldrig namn, personnummer, rum eller säng.';

interface QuestionScreenProps {
  step: Step;
  answer: Answer | undefined;
  /** Antal PVK, för "PVK 2 av 3". */
  pvkTotal: number;
  /** Formaterad mätmånad/datum för patienten, t.ex. "november 2026". */
  period?: string;
  steps: Step[];
  svar: Answers;
  /** Antal besvarade följdfrågor som tas bort om frågan hoppas över. */
  skipLoss: number;
  /** Antal besvarade följdfrågor som tas bort om ett nytt svar sparas. */
  lossFor?(answer: Answer): number;
  backLabel: string;
  /** Läser utkastet. Sätts av komponenten och används av flödet innan det byter steg. */
  draftRef: RefObject<(() => Draft) | null>;
  onAnswer(answer: Answer): void;
  onBack(): void;
  onJump(target: StepKey | 'review'): void;
}

const NONE_ID = '__inga';

interface Choice {
  id: string;
  label: string;
  option?: Option;
}

const now = () => performance.now();

const isTextField = (el: EventTarget | null) =>
  el instanceof HTMLElement && el.closest('input, textarea, select, [contenteditable="true"]') !== null;
const isControl = (el: EventTarget | null) =>
  el instanceof HTMLElement && el.closest('button, a[href], summary, input, textarea, select') !== null;

export function QuestionScreen(props: QuestionScreenProps) {
  const { step, answer, pvkTotal, period, steps, svar, skipLoss, lossFor, backLabel, draftRef, onAnswer, onBack, onJump } = props;
  const { question } = step;
  const shownAt = useRef(now());
  const headingRef = useRef<HTMLHeadingElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const otherRef = useRef<HTMLInputElement>(null);
  const ids = useId();

  const storedMulti = answer?.kind === 'multi' ? answer : undefined;
  const storedText = answer?.kind === 'text' ? answer.text : '';
  const [values, setValues] = useState<string[]>(storedMulti?.values ?? []);
  const [other, setOther] = useState(storedMulti?.other ?? '');
  const [text, setText] = useState(storedText);
  const [confirmSkip, setConfirmSkip] = useState(false);
  const closeConfirmSkip = useCallback(() => setConfirmSkip(false), []);
  const [confirmChange, setConfirmChange] = useState<{ choiceId: string; answer: Answer; lost: number } | null>(null);
  const closeConfirmChange = useCallback(() => setConfirmChange(null), []);
  const [showList, setShowList] = useState(false);
  /** Val som just aktiverats (t.ex. med siffertangent), för tydlig visuell återkoppling. */
  const [flashId, setFlashId] = useState<string | null>(null);
  const commitTimer = useRef<number | null>(null);
  const pulseTimer = useRef<number | null>(null);
  /** Ett försök att lämna frågan stoppades av texten. */
  const [leaveBlocked, setLeaveBlocked] = useState(false);

  useEffect(() => {
    headingRef.current?.focus();
    return () => {
      if (commitTimer.current !== null) window.clearTimeout(commitTimer.current);
      if (pulseTimer.current !== null) window.clearTimeout(pulseTimer.current);
    };
  }, []);

  const textError = validateNoPersonalData(text, 'Kommentaren').reason;
  const otherError = validateNoPersonalData(other, 'Texten för Annat').reason;
  const hasTextOption = question.options.some(o => o.hasText && values.includes(o.id));

  const choices: Choice[] = [
    ...question.options.map(o => ({ id: o.id, label: o.label, option: o })),
    ...(question.allowNone ? [{ id: NONE_ID, label: 'Inga' }] : []),
  ];

  /** Kör bara om steget har visats tillräckligt länge och inte redan håller på att gå vidare. */
  const guard = (action: () => void) => {
    if (commitTimer.current !== null) return;
    if (acceptsInput(shownAt.current, now())) action();
  };

  /** Visar valet markerat en kort stund innan flödet går vidare till nästa fråga. */
  const commitChoice = (choiceId: string, value: Answer, skipConfirm = false) => {
    if (commitTimer.current !== null) return;
    if (!skipConfirm && lossFor) {
      const lost = lossFor(value);
      if (lost > 0) {
        setConfirmChange({ choiceId, answer: value, lost });
        return;
      }
    }
    setFlashId(choiceId);
    commitTimer.current = window.setTimeout(() => {
      commitTimer.current = null;
      onAnswer(value);
    }, 140);
  };

  const multiAnswer = (): Answer => ({ kind: 'multi', values, ...(hasTextOption ? { other } : {}) });

  const next = () => {
    if (question.type === 'single') {
      // Behåller svaret och går vidare som efter ett svar.
      if (answer?.kind === 'choice') onAnswer(answer);
      return;
    }
    if (question.type === 'text') {
      if (textError) {
        textRef.current?.focus();
        return;
      }
      onAnswer({ kind: 'text', text });
      return;
    }
    if (question.type === 'multi') {
      if (values.length === 0) return;
      if (hasTextOption && otherError) {
        otherRef.current?.focus();
        return;
      }
      onAnswer(multiAnswer());
    }
  };

  const choose = (choice: Choice) => {
    if (question.type === 'single') {
      commitChoice(choice.id, { kind: 'choice', value: choice.id });
      return;
    }
    if (choice.id === NONE_ID) {
      commitChoice(choice.id, { kind: 'multi', values: [] });
      return;
    }
    if (choice.option?.exclusive) {
      commitChoice(choice.id, { kind: 'multi', values: [choice.id] });
      return;
    }
    if (pulseTimer.current !== null) window.clearTimeout(pulseTimer.current);
    setFlashId(choice.id);
    pulseTimer.current = window.setTimeout(() => {
      pulseTimer.current = null;
      setFlashId(null);
    }, 180);
    const exclusive = new Set(question.options.filter(o => o.exclusive).map(o => o.id));
    const selected = values.includes(choice.id);
    setValues(question.options
      .map(o => o.id)
      .filter(id => !exclusive.has(id) && (id === choice.id ? !selected : values.includes(id))));
    if (selected && choice.option?.hasText) setOther('');
  };

  const typedText = question.type === 'text'
    ? text.trim() !== '' && text !== storedText
    : hasTextOption && other.trim() !== '' && other !== (storedMulti?.other ?? '');

  // Ett sparat svar ersätts bara efter bekräftelse, eftersom följdfrågornas svar kan försvinna.
  const replacesAnswer = isAnswered(answer);

  const skip = () => {
    if (typedText || replacesAnswer) setConfirmSkip(true);
    else onAnswer({ kind: 'skipped' });
  };

  // Utkastet läses av flödet när användaren går till ett annat steg.
  const readDraft = (): Draft => {
    let candidate: Answer | null = null;
    if (question.type === 'text' && text !== storedText) {
      if (textError) {
        setLeaveBlocked(true);
        textRef.current?.focus();
        return { kind: 'blocked' };
      }
      candidate = { kind: 'text', text };
    }
    if (question.type === 'multi' && values.length > 0) {
      if (hasTextOption && otherError) {
        setLeaveBlocked(true);
        otherRef.current?.focus();
        return { kind: 'blocked' };
      }
      candidate = normalizeAnswer(question, multiAnswer());
    }
    if (!candidate || JSON.stringify(candidate) === JSON.stringify(answer)) return { kind: 'none' };
    return { kind: 'answer', answer: candidate };
  };

  useLayoutEffect(() => {
    draftRef.current = readDraft;
    return () => {
      if (draftRef.current === readDraft) draftRef.current = null;
    };
  });

  // Tangentbordet läser alltid de senaste funktionerna.
  const latest = useRef({ choose, next, onBack, choices, confirmSkip, confirmChange });
  latest.current = { choose, next, onBack, choices, confirmSkip, confirmChange };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const current = latest.current;
      if (current.confirmSkip || current.confirmChange || document.querySelector('[aria-modal="true"]')) return;
      // En nedhållen Enter eller mellanslag på en knapp ska inte trycka den om och om igen.
      if (e.repeat && (e.key === 'Enter' || e.key === ' ')) {
        if (isControl(e.target) && !isTextField(e.target)) e.preventDefault();
        return;
      }
      if (e.key === 'Backspace' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !isTextField(e.target)) {
        e.preventDefault();
        guard(current.onBack);
        return;
      }
      const index = keyToOptionIndex(e, current.choices.length, isTextField(e.target));
      if (index !== null) {
        e.preventDefault();
        guard(() => current.choose(current.choices[index]));
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !isControl(e.target)) {
        e.preventDefault();
        guard(current.next);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
    // guard och question är oförändrade så länge komponenten är monterad. next läses via latest.
  }, []);

  const onFieldEnter = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (!e.repeat) guard(next);
  };

  const isPressed = (choice: Choice) => {
    if (question.type === 'single') return answer?.kind === 'choice' && answer.value === choice.id;
    if (choice.id === NONE_ID) return storedMulti?.values.length === 0 && values.length === 0;
    return values.includes(choice.id);
  };

  const index = steps.findIndex(s => s.key === step.key);
  const progressPct = steps.length > 0 ? Math.round(((index + 1) / steps.length) * 100) : 0;
  const hintId = `${ids}-hint`;
  const errorId = `${ids}-error`;

  return (
    <section
      aria-labelledby={`${ids}-heading`}
      className={`space-y-5 rounded-2xl border border-slate-300 border-l-4 bg-white p-5 shadow-xs sm:p-6 ${categoryAccentClass(question.tag)}`}
    >
      <div className="space-y-3">
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between text-xs font-semibold text-slate-800">
            <span>Framsteg</span>
            <span className="tabular-nums">Fråga {index + 1} av {steps.length}</span>
          </div>
          <div
            role="progressbar"
            aria-label="Framsteg i formuläret"
            aria-valuemin={1}
            aria-valuemax={steps.length}
            aria-valuenow={index + 1}
            className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
          >
            <div className="h-full rounded-full bg-teal-700 transition-all duration-200" style={{ width: `${progressPct}%` }} />
          </div>
        </div>

        <QuestionContextStrip step={step} steps={steps} index={index} pvkTotal={pvkTotal} period={period} />

        <div className="space-y-1.5">
          <h1
            id={`${ids}-heading`}
            ref={headingRef}
            tabIndex={-1}
            className="font-display text-2xl font-bold tracking-tight text-slate-950 focus:outline-none sm:text-3xl"
          >
            {question.label}
          </h1>
          {question.type === 'multi' && (
            <p className="text-sm text-slate-800">Välj ett eller flera svar och tryck sedan Nästa.</p>
          )}
          {choices.length > 0 && (
            <p className="text-sm text-slate-700">Siffertangenterna 1–{choices.length} väljer svar.</p>
          )}
        </div>
      </div>

      {choices.length > 0 && (
        <div
          className={
            question.type === 'single' && choices.length === 2
              ? 'grid grid-cols-2 gap-3'
              : choices.length >= 2
                ? 'grid grid-cols-1 gap-2.5 sm:grid-cols-2'
                : 'grid gap-2.5'
          }
          role="group"
          aria-label="Svar"
        >
          {choices.map((choice, i) => {
            const flashed = flashId === choice.id;
            const pressed = isPressed(choice) || (flashed && commitTimer.current !== null);
            return (
              <button
                key={choice.id}
                type="button"
                aria-pressed={pressed}
                onClick={() => guard(() => choose(choice))}
                className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border-2 px-3.5 py-2.5 text-left text-sm font-semibold transition-all duration-100 sm:text-base ${
                  flashed
                    ? 'scale-[0.99] border-teal-700 bg-teal-100 text-teal-950 ring-2 ring-teal-700'
                    : pressed
                      ? 'border-teal-800 bg-teal-50 text-teal-950'
                      : 'border-slate-400 bg-white text-slate-950 hover:border-slate-600 hover:bg-slate-50'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-xs font-bold tabular-nums sm:h-8 sm:w-8 sm:text-sm ${
                    pressed || flashed ? 'bg-teal-800 text-white' : 'bg-slate-200 text-slate-900'
                  }`}
                >
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1 leading-snug">{choice.label}</span>
                {pressed && <Check className="h-5 w-5 shrink-0 text-teal-800" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}

      {question.type === 'multi' && hasTextOption && (
        <div className="space-y-1">
          <label htmlFor={`${ids}-other`} className="block text-sm font-semibold text-slate-900">
            Beskriv annat
          </label>
          <input
            id={`${ids}-other`}
            ref={otherRef}
            type="text"
            value={other}
            onChange={e => setOther(e.target.value)}
            onKeyDown={onFieldEnter}
            aria-invalid={otherError ? true : undefined}
            aria-describedby={`${hintId}${otherError ? ` ${errorId}` : ''}`}
            className="min-h-[44px] w-full rounded-lg border border-slate-500 bg-white px-3 py-2 text-base text-slate-950"
          />
          <p id={hintId} className="text-sm text-slate-700">{PRIVACY_HINT}</p>
          {otherError && <p id={errorId} role="alert" className="text-sm font-semibold text-rose-800">{otherError}</p>}
        </div>
      )}

      {question.type === 'text' && (
        <div className="space-y-1">
          <label htmlFor={`${ids}-text`} className="block text-sm font-semibold text-slate-900">
            Kommentar (valfri)
          </label>
          <textarea
            id={`${ids}-text`}
            ref={textRef}
            rows={4}
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={onFieldEnter}
            aria-invalid={textError ? true : undefined}
            aria-describedby={`${hintId}${textError ? ` ${errorId}` : ''}`}
            className="w-full rounded-lg border border-slate-500 bg-white px-3 py-2 text-base text-slate-950"
          />
          <p id={hintId} className="text-sm text-slate-700">
            {PRIVACY_HINT} Enter går vidare, Skift+Enter ger ny rad.
          </p>
          {textError && <p id={errorId} role="alert" className="text-sm font-semibold text-rose-800">{textError}</p>}
        </div>
      )}

      {leaveBlocked && (textError || (hasTextOption && otherError)) && (
        <p role="alert" className="rounded-lg border border-rose-800 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-950">
          Du är kvar på frågan. Texten har inte sparats eftersom den kan likna ett person- eller telefonnummer.
          Ändra texten eller ta bort den innan du går vidare.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => guard(onBack)} className={SECONDARY_BUTTON}>
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          {backLabel}
        </button>
        <button type="button" onClick={() => guard(skip)} className={SECONDARY_BUTTON}>
          <SkipForward className="h-4 w-4 shrink-0" aria-hidden="true" />
          Hoppa över
        </button>
        {(question.type !== 'single' || answer?.kind === 'choice') && (
          <button
            type="button"
            onClick={() => guard(next)}
            disabled={question.type === 'multi' && values.length === 0}
            className={`${PRIMARY_BUTTON} disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-800`}
          >
            Nästa
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        )}
        {question.type === 'multi' && values.length === 0 && (
          <p className="text-sm text-slate-700">
            {question.allowNone ? 'Välj minst ett svar, eller Inga.' : 'Välj minst ett svar.'}
          </p>
        )}
      </div>

      <div className="border-t border-slate-300 pt-4">
        <button
          type="button"
          aria-expanded={showList}
          aria-controls={`${ids}-list`}
          onClick={() => guard(() => setShowList(open => !open))}
          className={SECONDARY_BUTTON}
        >
          Alla frågor
          <ChevronDown className={`h-4 w-4 shrink-0 ${showList ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        {showList && (
          <ol id={`${ids}-list`} aria-label="Alla frågor" className="mt-3 divide-y divide-slate-200 rounded-xl border border-slate-300 bg-white">
            {steps.map((s, i) => (
              <li key={s.key}>
                <button
                  type="button"
                  aria-current={s.key === step.key ? 'step' : undefined}
                  onClick={() => guard(() => onJump(s.key))}
                  className={`flex min-h-[44px] w-full flex-wrap items-baseline gap-x-3 px-4 py-2 text-left text-sm hover:bg-slate-50 ${
                    s.key === step.key ? 'bg-teal-50 font-semibold' : ''
                  }`}
                >
                  <span className="tabular-nums text-slate-700">{i + 1}.</span>
                  <span className="min-w-0 flex-1 text-slate-950">
                    {s.pvk ? `PVK ${s.pvk}: ` : ''}{s.question.label}
                  </span>
                  <span className={s.question.type === 'text' || isAnswered(svar[s.key]) ? 'text-slate-800' : 'font-semibold text-amber-900'}>
                    {answerText(s.question, svar[s.key])}
                  </span>
                </button>
              </li>
            ))}
            <li>
              <button
                type="button"
                onClick={() => guard(() => onJump('review'))}
                className="flex min-h-[44px] w-full items-center px-4 py-2 text-left text-sm font-semibold text-teal-900 hover:bg-slate-50"
              >
                Granska och spara
              </button>
            </li>
          </ol>
        )}
      </div>

      <AccessibleModal
        isOpen={confirmSkip}
        title="Hoppa över frågan?"
        description={skipQuestion({ replaces: replacesAnswer, lost: skipLoss, typed: typedText })}
        onClose={closeConfirmSkip}
      >
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={closeConfirmSkip} className={SECONDARY_BUTTON}>
            Avbryt
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirmSkip(false);
              onAnswer({ kind: 'skipped' });
            }}
            className={replacesAnswer ? DANGER_BUTTON : PRIMARY_BUTTON}
          >
            {replacesAnswer ? 'Ja, hoppa över och ta bort' : 'Hoppa över'}
          </button>
        </div>
      </AccessibleModal>
      <AccessibleModal
        isOpen={confirmChange !== null}
        title="Ändra svaret?"
        description={confirmChange?.lost === 1
          ? 'Ändringen tar bort svaret på 1 följdfråga.'
          : `Ändringen tar bort svaren på ${confirmChange?.lost ?? 0} följdfrågor.`}
        onClose={closeConfirmChange}
      >
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={closeConfirmChange} className={SECONDARY_BUTTON}>
            Avbryt
          </button>
          <button
            type="button"
            onClick={() => {
              const target = confirmChange;
              setConfirmChange(null);
              if (target) commitChoice(target.choiceId, target.answer, true);
            }}
            className={DANGER_BUTTON}
          >
            Ja, ändra och ta bort följdsvar
          </button>
        </div>
      </AccessibleModal>
    </section>
  );
}
