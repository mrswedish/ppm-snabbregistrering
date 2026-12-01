import { useState, type FormEvent } from 'react';
import type { AuthWard, Organization } from '../domain/authClient';
import { ENHETER, SJUKHUS, getCatalog } from '../domain/catalog';
import type { ModuleId, Settings } from '../domain/types';
import { validateNoPersonalData } from '../utils/gdpr';
import { MONTHS_SV, currentMonth } from './format';
import { PRIMARY_BUTTON } from './styles';

const ANNAN = '__annan__';

interface SetupViewProps {
  initial: Settings | null;
  onStart(s: Settings): void;
  /** Organisation från servern (admin ser alla konfigurerade sjukhus och avdelningar). */
  organization?: Organization | null;
  /** Låst avdelning för ett avdelningskonto. */
  lockedWard?: AuthWard | null;
}

type Field = 'sjukhus' | 'enhet' | 'egen' | 'datum' | 'moduler';
type Errors = Partial<Record<Field, string>>;

const FIELDS: Field[] = ['sjukhus', 'enhet', 'egen', 'datum', 'moduler'];
const FOCUS_ID: Record<Field, string> = {
  sjukhus: 'setup-sjukhus-0',
  enhet: 'setup-enhet',
  egen: 'setup-egen',
  datum: 'setup-datum',
  moduler: 'setup-moduler-fieldset',
};

const INPUT = 'mt-1.5 block min-h-[44px] w-full rounded-lg border border-slate-500 bg-white px-3 py-2 text-base text-slate-950';
const CHOICE = 'flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-slate-500 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-100 has-checked:border-teal-800 has-checked:bg-teal-50';
const LEGEND = 'text-sm font-semibold text-slate-900';

const toMonth = (value?: string) => (value && /^\d{4}-\d{2}/.test(value) ? value.slice(0, 7) : currentMonth());

function yearOptions(selectedYear: number): number[] {
  const nowYear = new Date().getFullYear();
  const years = new Set([nowYear - 1, nowYear, nowYear + 1, selectedYear]);
  return [...years].sort((a, b) => a - b);
}

function ownUnitError(text: string): string | undefined {
  if (!text.trim()) return 'Skriv enhetens namn.';
  return validateNoPersonalData(text, 'Enhetsnamnet').reason;
}

function ErrorText({ field, errors }: { field: Field; errors: Errors }) {
  if (!errors[field]) return null;
  return (
    <p id={`setup-${field}-fel`} role="alert" className="mt-1.5 text-sm font-medium text-rose-800">
      {errors[field]}
    </p>
  );
}

export function SetupView({ initial, onStart, organization, lockedWard }: SetupViewProps) {
  const hospitalNames = organization && organization.hospitals.length > 0
    ? organization.hospitals.map(h => h.name)
    : SJUKHUS;

  const activeCatalogModules = getCatalog().modules.filter(m => !m.archived);
  const allowedModules = lockedWard
    ? activeCatalogModules.filter(m => lockedWard.modules.includes(m.id))
    : activeCatalogModules;

  const allOrgUnitNames = organization ? organization.wards.map(w => w.name) : ENHETER.flatMap(g => g.namn);
  const listed = allOrgUnitNames.includes(initial?.enhet ?? '');
  const [sjukhus, setSjukhus] = useState(lockedWard?.hospitalName ?? initial?.sjukhus ?? '');
  const [val, setVal] = useState(lockedWard ? lockedWard.name : (initial ? (listed ? initial.enhet : ANNAN) : ''));
  const [egen, setEgen] = useState(lockedWard ? '' : (initial && !listed ? initial.enhet : ''));
  const [datum, setDatum] = useState(() => toMonth(initial?.datum));
  const [moduler, setModuler] = useState<ModuleId[]>(() => {
    const base = initial?.moduler ?? (lockedWard ? lockedWard.modules : []);
    return allowedModules.map(m => m.id).filter(id => base.includes(id));
  });
  const [errors, setErrors] = useState<Errors>({});

  // När ett sjukhus är valt visas bara det sjukhusets avdelningar i rullistan.
  const selectedHospital = organization?.hospitals.find(h => h.name === sjukhus);
  const unitGroups = organization
    ? (selectedHospital ? [selectedHospital] : organization.hospitals)
      .map(h => ({
        grupp: h.name,
        namn: organization.wards.filter(w => w.hospitalId === h.id).map(w => w.name),
      }))
      .filter(g => g.namn.length > 0)
    : ENHETER;

  const invalid = (field: Field) => (errors[field] ? true : undefined);
  const describedBy = (field: Field, help?: string) =>
    [help, errors[field] ? `setup-${field}-fel` : undefined].filter(Boolean).join(' ') || undefined;
  const clear = (field: Field) => setErrors(current => ({ ...current, [field]: undefined }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const resolvedHospital = lockedWard ? lockedWard.hospitalName : sjukhus;
    const enhet = lockedWard ? lockedWard.name : (val === ANNAN ? egen : val).trim();
    const chosen = allowedModules.map(m => m.id).filter(id => moduler.includes(id));
    const found: Errors = {
      sjukhus: lockedWard || hospitalNames.includes(resolvedHospital) ? undefined : 'Välj sjukhus.',
      enhet: lockedWard || val ? undefined : 'Välj enhet.',
      egen: !lockedWard && val === ANNAN ? ownUnitError(egen) : undefined,
      datum: /^\d{4}-(0[1-9]|1[0-2])$/.test(datum) ? undefined : 'Välj mätmånad.',
      moduler: chosen.length > 0 ? undefined : 'Välj minst ett område.',
    };
    setErrors(found);
    const first = FIELDS.find(field => found[field]);
    if (first) {
      document.getElementById(FOCUS_ID[first])?.focus();
      return;
    }
    onStart({ sjukhus: resolvedHospital, enhet, datum, moduler: chosen });
  };

  return (
    <form noValidate onSubmit={submit} className="max-w-2xl space-y-6 rounded-xl border border-slate-300 bg-white p-5 sm:p-6">
      {lockedWard ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900">
          <p className="font-semibold text-slate-950">{lockedWard.name}</p>
          <p className="text-slate-700">{lockedWard.hospitalName}</p>
        </div>
      ) : (
        <>
          <fieldset aria-describedby={describedBy('sjukhus')}>
            <legend className={LEGEND}>Sjukhus</legend>
            <div className="mt-2 flex flex-wrap gap-2.5">
              {hospitalNames.map((namn, index) => (
                <label key={namn} className={CHOICE}>
                  <input
                    id={`setup-sjukhus-${index}`}
                    type="radio"
                    name="sjukhus"
                    value={namn}
                    checked={sjukhus === namn}
                    aria-invalid={invalid('sjukhus')}
                    onChange={() => {
                      setSjukhus(namn);
                      clear('sjukhus');
                      if (organization && val && val !== ANNAN) {
                        const targetHospital = organization.hospitals.find(h => h.name === namn);
                        const stillMatches = targetHospital && organization.wards.some(
                          w => w.hospitalId === targetHospital.id && w.name === val,
                        );
                        if (!stillMatches) setVal('');
                      }
                    }}
                    className="h-5 w-5 shrink-0 accent-teal-800"
                  />
                  {namn}
                </label>
              ))}
            </div>
            <ErrorText field="sjukhus" errors={errors} />
          </fieldset>

          <div>
            <label htmlFor="setup-enhet" className={LEGEND}>Enhet</label>
            <select
              id="setup-enhet"
              value={val}
              aria-invalid={invalid('enhet')}
              aria-describedby={describedBy('enhet')}
              onChange={event => {
                const selected = event.target.value;
                setVal(selected);
                clear('enhet');
                clear('egen');
                if (organization) {
                  const matchedWard = organization.wards.find(w => w.name === selected);
                  if (matchedWard) {
                    const matchedHospital = organization.hospitals.find(h => h.id === matchedWard.hospitalId);
                    if (matchedHospital) {
                      setSjukhus(matchedHospital.name);
                      clear('sjukhus');
                    }
                    setModuler(matchedWard.modules);
                    clear('moduler');
                  }
                }
              }}
              className={INPUT}
            >
              <option value="" disabled>Välj enhet</option>
              {unitGroups.map(group => (
                <optgroup key={group.grupp} label={group.grupp}>
                  {group.namn.map(namn => <option key={`${group.grupp}-${namn}`} value={namn}>{namn}</option>)}
                </optgroup>
              ))}
              <option value={ANNAN}>Annan enhet</option>
            </select>
            <ErrorText field="enhet" errors={errors} />
          </div>

          {val === ANNAN && (
            <div>
              <label htmlFor="setup-egen" className={LEGEND}>Enhetens namn</label>
              <input
                id="setup-egen"
                type="text"
                autoComplete="off"
                maxLength={80}
                value={egen}
                aria-invalid={invalid('egen')}
                aria-describedby={describedBy('egen', 'setup-egen-hjalp')}
                onChange={event => {
                  const text = event.target.value;
                  setEgen(text);
                  setErrors(current => ({ ...current, egen: validateNoPersonalData(text, 'Enhetsnamnet').reason }));
                }}
                className={INPUT}
              />
              <p id="setup-egen-hjalp" className="mt-1.5 text-sm text-slate-700">
                Skriv inte namn, personnummer, rum eller säng.
              </p>
              <ErrorText field="egen" errors={errors} />
            </div>
          )}
        </>
      )}

      <div>
        <span className={LEGEND}>Mätmånad</span>
        <div className="mt-1.5 flex flex-wrap gap-2.5">
          <select
            id="setup-datum"
            aria-label="Månad"
            value={datum.slice(5, 7)}
            aria-invalid={invalid('datum')}
            aria-describedby={describedBy('datum')}
            onChange={event => {
              setDatum(`${datum.slice(0, 4)}-${event.target.value}`);
              clear('datum');
            }}
            className="min-h-[44px] rounded-lg border border-slate-500 bg-white px-3 py-2 text-base text-slate-950 capitalize"
          >
            {MONTHS_SV.map((label, i) => {
              const code = String(i + 1).padStart(2, '0');
              return <option key={code} value={code}>{label}</option>;
            })}
          </select>
          <select
            aria-label="År"
            value={datum.slice(0, 4)}
            onChange={event => {
              setDatum(`${event.target.value}-${datum.slice(5, 7)}`);
              clear('datum');
            }}
            className="min-h-[44px] rounded-lg border border-slate-500 bg-white px-3 py-2 text-base text-slate-950 tabular-nums"
          >
            {yearOptions(Number(datum.slice(0, 4))).map(y => (
              <option key={y} value={String(y)}>{y}</option>
            ))}
          </select>
        </div>
        <ErrorText field="datum" errors={errors} />
      </div>

      <fieldset id="setup-moduler-fieldset" tabIndex={-1} aria-describedby={describedBy('moduler', 'setup-moduler-hjalp')}>
        <legend className={LEGEND}>Områden</legend>
        <p id="setup-moduler-hjalp" className="mt-1 text-sm text-slate-700">Välj minst ett.</p>
        <div className="mt-2 flex flex-wrap gap-2.5">
          {allowedModules.map(module => (
            <label key={module.id} className={CHOICE}>
              <input
                id={`setup-modul-${module.id}`}
                type="checkbox"
                checked={moduler.includes(module.id)}
                aria-invalid={invalid('moduler')}
                onChange={event => {
                  const { checked } = event.target;
                  setModuler(current =>
                    checked ? [...current, module.id] : current.filter(id => id !== module.id));
                  clear('moduler');
                }}
                className="h-5 w-5 shrink-0 accent-teal-800"
              />
              {module.label}
            </label>
          ))}
        </div>
        <ErrorText field="moduler" errors={errors} />
      </fieldset>

      <button type="submit" className={PRIMARY_BUTTON}>
        {initial ? 'Spara inställningar' : 'Starta registrering'}
      </button>
    </form>
  );
}
