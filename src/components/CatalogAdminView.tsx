// Adminvy för att skapa nya mätområden samt skapa, redigera, sortera och arkivera frågor.
import { useCallback, useState, type FormEvent } from 'react';
import { Archive, ArrowDown, ArrowUp, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import {
  createModuleRequest,
  createQuestionRequest,
  deleteQuestionRequest,
  reorderModuleQuestionsRequest,
  updateModuleRequest,
  updateQuestionRequest,
} from '../domain/authClient';
import { getCatalog, setActiveCatalog, type Catalog, type Option, type Question } from '../domain/catalog';
import { AccessibleModal } from './AccessibleModal';
import { DANGER_BUTTON, DANGER_OUTLINE_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON } from './styles';

interface CatalogAdminViewProps {
  onCatalogChanged(catalog: Catalog): void;
  onMessage(msg: { type: 'success' | 'error'; text: string }): void;
}

const INPUT = 'mt-1 block min-h-[44px] w-full rounded-lg border border-slate-500 bg-white px-3 py-2 text-sm text-slate-950';
const TAGS: Question['tag'][] = ['Journal', 'Hos patienten', 'Bedömning', 'Fritext'];
const TYPE_LABELS: Record<Question['type'], string> = {
  single: 'Enkelval',
  multi: 'Flerval',
  text: 'Fritext',
};

interface QuestionFormState {
  mode: 'create' | 'edit';
  id?: string;
  module: string;
  label: string;
  tag: Question['tag'];
  type: Question['type'];
  allowNone: boolean;
  options: Option[];
  showIfId: string;
  showIfEquals: string;
}

function emptyForm(moduleId: string): QuestionFormState {
  return {
    mode: 'create',
    module: moduleId,
    label: '',
    tag: 'Journal',
    type: 'single',
    allowNone: false,
    options: [
      { id: 'ja', label: 'Ja' },
      { id: 'nej', label: 'Nej' },
    ],
    showIfId: '',
    showIfEquals: '',
  };
}

function formFromQuestion(q: Question): QuestionFormState {
  return {
    mode: 'edit',
    id: q.id,
    module: q.module,
    label: q.label,
    tag: q.tag,
    type: q.type,
    allowNone: Boolean(q.allowNone),
    options: q.options.map(o => ({ ...o })),
    showIfId: q.showIf?.id ?? '',
    showIfEquals: q.showIf?.equals ?? '',
  };
}

export function CatalogAdminView({ onCatalogChanged, onMessage }: CatalogAdminViewProps) {
  const [catalog, setCatalog] = useState<Catalog>(() => getCatalog());
  const [selectedModule, setSelectedModule] = useState<string>(() => catalog.modules[0]?.id ?? 'fall');
  const [newModuleLabel, setNewModuleLabel] = useState('');
  const [editingModuleLabel, setEditingModuleLabel] = useState<string | null>(null);
  const [form, setForm] = useState<QuestionFormState | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Question | null>(null);

  const closeForm = useCallback(() => setForm(null), []);
  const closeDelete = useCallback(() => setPendingDelete(null), []);

  const applyCatalog = (next: Catalog, text: string) => {
    setActiveCatalog(next);
    setCatalog(next);
    onCatalogChanged(next);
    onMessage({ type: 'success', text });
  };

  const fail = (err: unknown) => {
    onMessage({ type: 'error', text: err instanceof Error ? err.message : 'Åtgärden misslyckades.' });
  };

  const activeMod = catalog.modules.find(m => m.id === selectedModule) ?? catalog.modules[0];
  const questionIds = activeMod ? (catalog.moduleQuestionIds[activeMod.id] ?? []) : [];
  const questions = questionIds.map(id => catalog.questions[id]).filter((q): q is Question => Boolean(q));
  const pvkQuestions = activeMod?.id === 'infart'
    ? catalog.pvkQuestionIds.map(id => catalog.questions[id]).filter((q): q is Question => Boolean(q))
    : [];

  const createModule = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await createModuleRequest(newModuleLabel);
      setNewModuleLabel('');
      setSelectedModule(res.module.id);
      applyCatalog(res.catalog, `Mätområdet "${res.module.label}" har skapats. Lägg nu till frågor nedan och aktivera det på önskade avdelningar.`);
    } catch (err) {
      fail(err);
    }
  };

  const saveModuleName = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeMod || editingModuleLabel === null) return;
    try {
      const res = await updateModuleRequest(activeMod.id, { label: editingModuleLabel });
      setEditingModuleLabel(null);
      applyCatalog(res.catalog, `Namnet uppdaterat till "${res.module.label}".`);
    } catch (err) {
      fail(err);
    }
  };

  const toggleArchiveModule = async () => {
    if (!activeMod) return;
    try {
      const nextArchived = !activeMod.archived;
      const res = await updateModuleRequest(activeMod.id, { archived: nextArchived });
      applyCatalog(
        res.catalog,
        nextArchived
          ? `Mätområdet "${activeMod.label}" är nu arkiverat.`
          : `Mätområdet "${activeMod.label}" är nu aktivt igen.`,
      );
    } catch (err) {
      fail(err);
    }
  };

  const moveQuestion = async (index: number, delta: -1 | 1) => {
    if (!activeMod) return;
    const target = index + delta;
    if (target < 0 || target >= questionIds.length) return;
    const nextOrder = [...questionIds];
    [nextOrder[index], nextOrder[target]] = [nextOrder[target], nextOrder[index]];
    try {
      const res = await reorderModuleQuestionsRequest(activeMod.id, nextOrder);
      applyCatalog(res.catalog, 'Frågeordningen har uppdaterats.');
    } catch (err) {
      fail(err);
    }
  };

  const saveQuestion = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const payload = {
      module: form.module,
      label: form.label,
      tag: form.tag,
      type: form.type,
      allowNone: form.type === 'multi' ? form.allowNone : false,
      options: form.type === 'text' ? [] : form.options,
      showIf: form.showIfId && form.showIfEquals
        ? { id: form.showIfId, equals: form.showIfEquals }
        : null,
    };
    try {
      if (form.mode === 'create') {
        const res = await createQuestionRequest(payload);
        setForm(null);
        applyCatalog(res.catalog, `Frågan "${res.question.label}" har lagts till.`);
      } else if (form.id) {
        const res = await updateQuestionRequest(form.id, payload);
        setForm(null);
        applyCatalog(res.catalog, `Frågan "${res.question.label}" har uppdaterats.`);
      }
    } catch (err) {
      fail(err);
    }
  };

  const toggleArchiveQuestion = async (q: Question) => {
    try {
      const nextArchived = !q.archived;
      const res = await updateQuestionRequest(q.id, { archived: nextArchived });
      applyCatalog(
        res.catalog,
        nextArchived ? `Frågan "${q.label}" är arkiverad.` : `Frågan "${q.label}" är aktiverad igen.`,
      );
    } catch (err) {
      fail(err);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setPendingDelete(null);
    try {
      const res = await deleteQuestionRequest(target.id);
      applyCatalog(
        res.catalog,
        res.archived
          ? `"${target.label}" hade befintliga svar och har därför arkiverats i stället för att raderas.`
          : `Frågan "${target.label}" har tagits bort.`,
      );
    } catch (err) {
      fail(err);
    }
  };

  // Möjliga villkorsfrågor (enkelvalsfrågor som ligger före den aktuella frågan i samma område).
  const candidateParents = (() => {
    if (!form || !activeMod) return [];
    const idx = form.mode === 'edit' && form.id ? questionIds.indexOf(form.id) : questionIds.length;
    const limit = idx === -1 ? 0 : idx;
    return questionIds
      .slice(0, limit)
      .map(id => catalog.questions[id])
      .filter((q): q is Question => Boolean(q && q.type === 'single' && !q.archived));
  })();
  const selectedParent = candidateParents.find(p => p.id === form?.showIfId);

  return (
    <section aria-labelledby="admin-catalog-heading" className="space-y-6 rounded-xl border border-slate-300 bg-white p-5 sm:p-6">
      <div>
        <h2 id="admin-catalog-heading" className="text-lg font-semibold text-slate-950">
          Frågor och mätområden <span className="ml-1 text-xs font-normal text-slate-600">(Katalog v{catalog.version})</span>
        </h2>
        <p className="mt-1 text-sm text-slate-700">
          Skapa nya mätområden, lägg till nya frågor och redigera befintliga kontrollpunkter. Frågor som redan har
          sparade svar arkiveras automatiskt så att historiska mätningar och rapporter förblir intakta.
        </p>
      </div>

      {/* Skapa nytt mätområde */}
      <form onSubmit={createModule} className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
        <div className="min-w-60 flex-1">
          <label htmlFor="new-module-label" className="block text-sm font-semibold text-slate-900">
            Nytt mätområde (kategori)
          </label>
          <input
            id="new-module-label"
            type="text"
            required
            maxLength={60}
            placeholder="T.ex. Trycksår, Nutrition eller Urinkateter"
            value={newModuleLabel}
            onChange={e => setNewModuleLabel(e.target.value)}
            className={INPUT}
          />
        </div>
        <button type="submit" className={PRIMARY_BUTTON}>
          <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
          Skapa mätområde
        </button>
      </form>

      {/* Välj mätområde */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Mätområden">
        {catalog.modules.map(m => {
          const active = activeMod?.id === m.id;
          const qCount = (catalog.moduleQuestionIds[m.id] ?? []).length;
          return (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setSelectedModule(m.id);
                setEditingModuleLabel(null);
              }}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-semibold ${
                active
                  ? 'border-teal-800 bg-teal-50 text-teal-950'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
              } ${m.archived ? 'opacity-65' : ''}`}
            >
              <span>{m.label}</span>
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs text-slate-800 tabular-nums">
                {qCount}
              </span>
              {m.archived && <span className="text-xs text-amber-900">(Arkiverad)</span>}
            </button>
          );
        })}
      </div>

      {/* Valt mätområde: rubrik, byt namn, arkivera, ny fråga */}
      {activeMod && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            {editingModuleLabel !== null ? (
              <form onSubmit={saveModuleName} className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  required
                  maxLength={60}
                  aria-label="Nytt namn på mätområde"
                  value={editingModuleLabel}
                  onChange={e => setEditingModuleLabel(e.target.value)}
                  className="min-h-[40px] rounded-lg border border-slate-500 bg-white px-3 py-1.5 text-sm text-slate-950"
                />
                <button type="submit" className={PRIMARY_BUTTON}>Spara namn</button>
                <button type="button" onClick={() => setEditingModuleLabel(null)} className={SECONDARY_BUTTON}>Avbryt</button>
              </form>
            ) : (
              <div>
                <h3 className="text-base font-bold text-slate-950">{activeMod.label}</h3>
                <p className="text-xs text-slate-700">
                  {questions.length} {questions.length === 1 ? 'fråga' : 'frågor'}
                  {activeMod.archived ? ' · Arkiverat område (visas inte för nya patienter)' : ''}
                </p>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {editingModuleLabel === null && (
                <button
                  type="button"
                  onClick={() => setEditingModuleLabel(activeMod.label)}
                  className={SECONDARY_BUTTON}
                >
                  <Pencil className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Byt namn
                </button>
              )}
              <button type="button" onClick={toggleArchiveModule} className={SECONDARY_BUTTON}>
                {activeMod.archived ? (
                  <>
                    <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Aktivera område
                  </>
                ) : (
                  <>
                    <Archive className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Arkivera område
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setForm(emptyForm(activeMod.id))}
                className={PRIMARY_BUTTON}
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                Ny fråga
              </button>
            </div>
          </div>

          {/* Lista med frågor i valt mätområde */}
          {questions.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-700">
              Det finns inga frågor i <strong>{activeMod.label}</strong> ännu. Klicka på <strong>Ny fråga</strong> för att börja.
            </p>
          ) : (
            <ol className="divide-y divide-slate-200 rounded-lg border border-slate-200">
              {questions.map((q, i) => (
                <li key={q.id} className={`flex flex-wrap items-start justify-between gap-3 px-4 py-3 ${q.archived ? 'bg-slate-50 opacity-70' : ''}`}>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-slate-800 tabular-nums">
                        {i + 1}. {q.id}
                      </span>
                      <span className="rounded bg-sky-50 px-2 py-0.5 text-sky-950 ring-1 ring-sky-700/30">{q.tag}</span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-800 ring-1 ring-slate-300">
                        {TYPE_LABELS[q.type]}
                      </span>
                      {q.showIf && (
                        <span className="rounded bg-amber-50 px-2 py-0.5 text-amber-950 ring-1 ring-amber-700/30">
                          Visas om {q.showIf.id} = {q.showIf.equals}
                        </span>
                      )}
                      {q.archived && (
                        <span className="rounded bg-rose-100 px-2 py-0.5 text-rose-950">Arkiverad</span>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-slate-950">{q.label}</p>
                    {q.options.length > 0 && (
                      <p className="text-xs text-slate-700">
                        Svar: {q.options.map(o => o.label).join(' · ')}
                        {q.allowNone ? ' · Inga' : ''}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={i === 0}
                      aria-label={`Flytta upp ${q.label}`}
                      onClick={() => void moveQuestion(i, -1)}
                      className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 disabled:opacity-40"
                    >
                      <ArrowUp className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={i === questions.length - 1}
                      aria-label={`Flytta ner ${q.label}`}
                      onClick={() => void moveQuestion(i, 1)}
                      className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 disabled:opacity-40"
                    >
                      <ArrowDown className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm(formFromQuestion(q))}
                      className={SECONDARY_BUTTON}
                    >
                      <Pencil className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Redigera
                    </button>
                    {q.archived ? (
                      <button
                        type="button"
                        onClick={() => void toggleArchiveQuestion(q)}
                        className={SECONDARY_BUTTON}
                      >
                        <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Aktivera
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPendingDelete(q)}
                        className={DANGER_OUTLINE_BUTTON}
                      >
                        <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Ta bort
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}

          {/* PVK-blockfrågor för Infarter */}
          {pvkQuestions.length > 0 && (
            <div className="space-y-2 pt-2">
              <h4 className="text-sm font-semibold text-slate-900">
                Upprepade kontrollpunkter per PVK (P1–P7)
              </h4>
              <ol className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {pvkQuestions.map(q => (
                  <li key={q.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-slate-700">{q.id} · {q.tag} · {TYPE_LABELS[q.type]}</p>
                      <p className="text-sm font-semibold text-slate-950">{q.label}</p>
                    </div>
                    <button type="button" onClick={() => setForm(formFromQuestion(q))} className={SECONDARY_BUTTON}>
                      <Pencil className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Redigera
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      {/* Modal: Skapa / Redigera fråga */}
      <AccessibleModal
        isOpen={form !== null}
        title={form?.mode === 'edit' ? `Redigera fråga (${form.id})` : 'Ny fråga'}
        maxWidthClass="max-w-2xl"
        onClose={closeForm}
      >
        {form && (
          <form onSubmit={saveQuestion} className="space-y-4">
            <div>
              <label htmlFor="q-label" className="block text-sm font-semibold text-slate-900">Frågetext</label>
              <input
                id="q-label"
                type="text"
                required
                value={form.label}
                onChange={e => setForm({ ...form, label: e.target.value })}
                className={INPUT}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="q-tag" className="block text-sm font-semibold text-slate-900">Kategori</label>
                <select
                  id="q-tag"
                  value={form.tag}
                  onChange={e => setForm({ ...form, tag: e.target.value as Question['tag'] })}
                  className={INPUT}
                >
                  {TAGS.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="q-type" className="block text-sm font-semibold text-slate-900">Frågetyp</label>
                <select
                  id="q-type"
                  value={form.type}
                  onChange={e => {
                    const nextType = e.target.value as Question['type'];
                    setForm({
                      ...form,
                      type: nextType,
                      options: nextType === 'text'
                        ? []
                        : (form.options.length > 0 ? form.options : [{ id: 'ja', label: 'Ja' }, { id: 'nej', label: 'Nej' }]),
                    });
                  }}
                  className={INPUT}
                >
                  <option value="single">Enkelval (ett svar)</option>
                  <option value="multi">Flerval (flera svar)</option>
                  <option value="text">Fritext (valfri kommentar)</option>
                </select>
              </div>
            </div>

            {form.type !== 'text' && (
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900">Svarsalternativ</span>
                  <button
                    type="button"
                    onClick={() => setForm({
                      ...form,
                      options: [...form.options, { id: '', label: '' }],
                    })}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-slate-400 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 hover:bg-slate-100"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Lägg till val
                  </button>
                </div>

                <div className="space-y-2">
                  {form.options.map((opt, idx) => (
                    <div key={idx} className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        required
                        aria-label={`Svarsalternativ ${idx + 1}`}
                        placeholder={`Alternativ ${idx + 1}`}
                        value={opt.label}
                        onChange={e => {
                          const next = form.options.map((o, i) => (i === idx ? { ...o, label: e.target.value } : o));
                          setForm({ ...form, options: next });
                        }}
                        className="min-h-[40px] min-w-44 flex-1 rounded-md border border-slate-400 bg-white px-2.5 py-1.5 text-sm text-slate-950"
                      />
                      {form.type === 'multi' && (
                        <>
                          <label className="inline-flex items-center gap-1 text-xs text-slate-800">
                            <input
                              type="checkbox"
                              checked={Boolean(opt.exclusive)}
                              onChange={e => {
                                const next = form.options.map((o, i) =>
                                  (i === idx ? { ...o, exclusive: e.target.checked || undefined } : o));
                                setForm({ ...form, options: next });
                              }}
                              className="h-4 w-4 accent-teal-800"
                            />
                            Uteslutande
                          </label>
                          <label className="inline-flex items-center gap-1 text-xs text-slate-800">
                            <input
                              type="checkbox"
                              checked={Boolean(opt.hasText)}
                              onChange={e => {
                                const next = form.options.map((o, i) =>
                                  (i === idx ? { ...o, hasText: e.target.checked || undefined } : o));
                                setForm({ ...form, options: next });
                              }}
                              className="h-4 w-4 accent-teal-800"
                            />
                            Fritextfält
                          </label>
                        </>
                      )}
                      {form.options.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Ta bort alternativ ${idx + 1}`}
                          onClick={() => setForm({ ...form, options: form.options.filter((_, i) => i !== idx) })}
                          className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md border border-rose-300 bg-white text-rose-800 hover:bg-rose-50"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {form.type === 'multi' && (
                  <label className="mt-2 inline-flex items-center gap-2 text-sm font-medium text-slate-900">
                    <input
                      type="checkbox"
                      checked={form.allowNone}
                      onChange={e => setForm({ ...form, allowNone: e.target.checked })}
                      className="h-4 w-4 accent-teal-800"
                    />
                    Visa knappen &quot;Inga&quot;
                  </label>
                )}
              </div>
            )}

            {/* Villkor (showIf) */}
            {candidateParents.length > 0 && !(form.id && catalog.pvkQuestionIds.includes(form.id as never)) && (
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="q-showif-id" className="block text-xs font-semibold text-slate-900">
                    Visningsvillkor (valfritt)
                  </label>
                  <select
                    id="q-showif-id"
                    value={form.showIfId}
                    onChange={e => {
                      const nextId = e.target.value;
                      const parent = candidateParents.find(p => p.id === nextId);
                      setForm({
                        ...form,
                        showIfId: nextId,
                        showIfEquals: parent?.options[0]?.id ?? '',
                      });
                    }}
                    className={INPUT}
                  >
                    <option value="">Visas alltid</option>
                    {candidateParents.map(p => (
                      <option key={p.id} value={p.id}>{p.id}: {p.label}</option>
                    ))}
                  </select>
                </div>
                {selectedParent && (
                  <div>
                    <label htmlFor="q-showif-eq" className="block text-xs font-semibold text-slate-900">
                      När svaret är
                    </label>
                    <select
                      id="q-showif-eq"
                      value={form.showIfEquals}
                      onChange={e => setForm({ ...form, showIfEquals: e.target.value })}
                      className={INPUT}
                    >
                      {selectedParent.options.map(o => (
                        <option key={o.id} value={o.id}>{o.label}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-3 pt-2">
              <button type="button" onClick={closeForm} className={SECONDARY_BUTTON}>Avbryt</button>
              <button type="submit" className={PRIMARY_BUTTON}>
                {form.mode === 'edit' ? 'Spara ändringar' : 'Lägg till fråga'}
              </button>
            </div>
          </form>
        )}
      </AccessibleModal>

      <AccessibleModal
        isOpen={pendingDelete !== null}
        title={`Ta bort "${pendingDelete?.label ?? ''}"?`}
        description="Om det redan finns registrerade svar på frågan arkiveras den i stället så att gamla mätningar inte förloras."
        onClose={closeDelete}
      >
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={closeDelete} className={SECONDARY_BUTTON}>Avbryt</button>
          <button type="button" onClick={() => void confirmDelete()} className={DANGER_BUTTON}>
            Ja, ta bort / arkivera
          </button>
        </div>
      </AccessibleModal>
    </section>
  );
}
