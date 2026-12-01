import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Building2, ClipboardList, KeyRound, Plus, Shield, Trash2, Users } from 'lucide-react';
import { getCatalog, type Catalog } from '../domain/catalog';
import {
  createHospitalRequest,
  createUserRequest,
  createWardRequest,
  deleteHospitalRequest,
  deleteUserRequest,
  deleteWardRequest,
  fetchAdminOverview,
  updateUserPasswordRequest,
  updateWardRequest,
  type AdminOverview,
  type AuthUser,
  type WardConfig,
} from '../domain/authClient';
import type { ModuleId } from '../domain/types';
import { AccessibleModal } from './AccessibleModal';
import { CatalogAdminView } from './CatalogAdminView';
import {
  DANGER_BUTTON, DANGER_OUTLINE_BUTTON, PAGE_HEADING, PRIMARY_BUTTON, SECONDARY_BUTTON,
} from './styles';

interface AdminViewProps {
  currentUserId: string;
  onOrganizationChanged(): void;
  onCatalogChanged(catalog: Catalog): void;
}

type AdminSection = 'hospitals' | 'wards' | 'users' | 'catalog';

const CARD = 'rounded-xl border border-slate-300 bg-white p-5 sm:p-6';
const INPUT = 'mt-1 block min-h-[44px] w-full rounded-lg border border-slate-500 bg-white px-3 py-2 text-sm text-slate-950';
const CHECK = 'inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 has-checked:border-teal-800 has-checked:bg-teal-50';

type Message = { type: 'success' | 'error'; text: string };
type PendingDelete =
  | { kind: 'hospital'; id: string; label: string }
  | { kind: 'ward'; id: string; label: string }
  | { kind: 'user'; id: string; label: string };

export function AdminView({ currentUserId, onOrganizationChanged, onCatalogChanged }: AdminViewProps) {
  const [section, setSection] = useState<AdminSection>('hospitals');
  const [wardFilterHospitalId, setWardFilterHospitalId] = useState<string>('all');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<Message | null>(null);
  const catalogModules = getCatalog().modules.filter(m => !m.archived);

  // Formulär: nytt sjukhus
  const [hospitalName, setHospitalName] = useState('');

  // Formulär: ny avdelning
  const [wardHospitalId, setWardHospitalId] = useState('');
  const [wardName, setWardName] = useState('');
  const [wardModules, setWardModules] = useState<ModuleId[]>(['fall', 'mun', 'infart']);

  // Formulär: nytt användarkonto
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'ward' | 'admin'>('ward');
  const [userWardId, setUserWardId] = useState('');

  // Dialoger
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [passwordTarget, setPasswordTarget] = useState<AuthUser | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const closeDelete = useCallback(() => setPendingDelete(null), []);
  const closePassword = useCallback(() => {
    setPasswordTarget(null);
    setNewPassword('');
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await fetchAdminOverview();
      setOverview(data);
      setWardHospitalId(prev => prev || data.hospitals[0]?.id || '');
      setUserWardId(prev => prev || data.wards[0]?.id || '');
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Kunde inte hämta data.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (action: () => Promise<void>, successText: string, notifyOrg = false) => {
    setMessage(null);
    try {
      await action();
      await load();
      if (notifyOrg) onOrganizationChanged();
      setMessage({ type: 'success', text: successText });
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Åtgärden misslyckades.' });
    }
  };

  const addHospital = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await createHospitalRequest(hospitalName);
      setHospitalName('');
    }, 'Sjukhuset har lagts till.', true);
  };

  const addWard = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await createWardRequest({ hospitalId: wardHospitalId, name: wardName, modules: wardModules });
      setWardName('');
    }, 'Avdelningen har skapats.', true);
  };

  const toggleWardModule = (ward: WardConfig, moduleId: ModuleId) => {
    const has = ward.modules.includes(moduleId);
    const next = has ? ward.modules.filter(m => m !== moduleId) : [...ward.modules, moduleId];
    if (next.length === 0) {
      setMessage({ type: 'error', text: 'Varje avdelning måste ha minst en mätning aktiverad.' });
      return;
    }
    void run(
      () => updateWardRequest(ward.id, { modules: next }).then(() => {}),
      `Mätningar uppdaterade för ${ward.name}.`,
      true,
    );
  };

  const changeWardHospital = (ward: WardConfig, hospitalId: string) => {
    if (ward.hospitalId === hospitalId) return;
    void run(
      () => updateWardRequest(ward.id, { hospitalId }).then(() => {}),
      `Sjukhus uppdaterat för ${ward.name}.`,
      true,
    );
  };

  const addUser = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await createUserRequest({
        username,
        password,
        role,
        wardId: role === 'ward' ? userWardId : null,
      });
      setUsername('');
      setPassword('');
    }, 'Användarkontot har skapats.');
  };

  const confirmDelete = () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setPendingDelete(null);
    if (target.kind === 'hospital') {
      void run(() => deleteHospitalRequest(target.id).then(() => {}), `Sjukhuset "${target.label}" har tagits bort.`, true);
    } else if (target.kind === 'ward') {
      void run(() => deleteWardRequest(target.id).then(() => {}), `Avdelningen "${target.label}" har tagits bort.`, true);
    } else {
      void run(() => deleteUserRequest(target.id).then(() => {}), `Kontot "${target.label}" har tagits bort.`);
    }
  };

  const saveNewPassword = (e: FormEvent) => {
    e.preventDefault();
    if (!passwordTarget) return;
    const target = passwordTarget;
    void run(async () => {
      await updateUserPasswordRequest(target.id, newPassword);
      closePassword();
    }, `Lösenordet har uppdaterats för ${target.username}.`);
  };

  if (loading) {
    return <p className="text-sm text-slate-700">Laddar administration…</p>;
  }
  if (!overview) {
    return <p role="alert" className="text-sm font-semibold text-rose-800">Kunde inte ladda administrationsvyn.</p>;
  }

  const hospitalById = new Map(overview.hospitals.map(h => [h.id, h.name]));
  const filteredWards = wardFilterHospitalId === 'all'
    ? overview.wards
    : overview.wards.filter(w => w.hospitalId === wardFilterHospitalId);

  const navItems: { id: AdminSection; label: string; count: number; icon: typeof Building2 }[] = [
    { id: 'hospitals', label: 'Sjukhus', count: overview.hospitals.length, icon: Building2 },
    { id: 'wards', label: 'Avdelningar & mätningar', count: overview.wards.length, icon: Shield },
    { id: 'users', label: 'Användare', count: overview.users.length, icon: Users },
    { id: 'catalog', label: 'Frågor & mätområden', count: getCatalog().modules.length, icon: ClipboardList },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 tabIndex={-1} className={PAGE_HEADING}>Administration</h1>
        <p className="mt-1 text-sm text-slate-800">
          Välj område nedan för att hantera sjukhus, avdelningar, användarkonton eller frågor och mätområden.
        </p>
      </div>

      {/* Underflikar för tydliga vyer */}
      <div role="tablist" aria-label="Administrationsvyer" className="flex flex-wrap gap-2 border-b border-slate-300 pb-3">
        {navItems.map(item => {
          const active = section === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setSection(item.id);
                setMessage(null);
              }}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors ${
                active
                  ? 'border-teal-800 bg-teal-800 text-white'
                  : 'border-slate-400 bg-white text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${
                  active ? 'bg-teal-950/40 text-white' : 'bg-slate-200 text-slate-800'
                }`}
              >
                {item.count}
              </span>
            </button>
          );
        })}
      </div>

      <div aria-live="polite" aria-atomic="true">
        {message && (
          <p
            className={`rounded-lg border px-4 py-3 text-sm font-medium ${
              message.type === 'error'
                ? 'border-rose-800 bg-rose-50 text-rose-950'
                : 'border-teal-800 bg-teal-50 text-teal-950'
            }`}
          >
            {message.text}
          </p>
        )}
      </div>

      {/* Vy 1: Sjukhus */}
      {section === 'hospitals' && (
        <section aria-labelledby="admin-hospitals" className={`${CARD} space-y-5`}>
          <div>
            <h2 id="admin-hospitals" className="text-lg font-semibold text-slate-950">Sjukhus</h2>
            <p className="mt-1 text-sm text-slate-700">
              Skapa nya sjukhus eller öppna ett sjukhus för att hantera dess avdelningar.
            </p>
          </div>

          <form onSubmit={addHospital} className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="min-w-60 flex-1">
              <label htmlFor="new-hospital-name" className="block text-sm font-semibold text-slate-900">
                Nytt sjukhus
              </label>
              <input
                id="new-hospital-name"
                type="text"
                required
                maxLength={80}
                placeholder="T.ex. Nässjö lasarett"
                value={hospitalName}
                onChange={e => setHospitalName(e.target.value)}
                className={INPUT}
              />
            </div>
            <button type="submit" className={PRIMARY_BUTTON}>
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              Lägg till sjukhus
            </button>
          </form>

          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
            {overview.hospitals.map(h => {
              const wardCount = overview.wards.filter(w => w.hospitalId === h.id).length;
              return (
                <li key={h.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div>
                    <span className="text-base font-semibold text-slate-950">{h.name}</span>
                    <span className="ml-2 text-slate-700 tabular-nums">
                      ({wardCount} {wardCount === 1 ? 'avdelning' : 'avdelningar'})
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setWardFilterHospitalId(h.id);
                        setWardHospitalId(h.id);
                        setSection('wards');
                      }}
                      className={SECONDARY_BUTTON}
                    >
                      Visa avdelningar
                      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={wardCount > 0}
                      title={wardCount > 0 ? 'Ta bort avdelningarna först' : undefined}
                      onClick={() => setPendingDelete({ kind: 'hospital', id: h.id, label: h.name })}
                      className={`${DANGER_OUTLINE_BUTTON} disabled:cursor-not-allowed disabled:opacity-50`}
                    >
                      <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Ta bort
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Vy 2: Avdelningar och mätningar */}
      {section === 'wards' && (
        <section aria-labelledby="admin-wards" className={`${CARD} space-y-5`}>
          <div>
            <h2 id="admin-wards" className="text-lg font-semibold text-slate-950">Avdelningar och mätningar</h2>
            <p className="mt-1 text-sm text-slate-700">
              Skapa avdelningar, koppla dem till sjukhus och välj vilka mätningar som ska vara aktiverade.
            </p>
          </div>

          <form onSubmit={addWard} className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <p className="text-sm font-semibold text-slate-900">Skapa ny avdelning</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="new-ward-hospital" className="block text-sm font-medium text-slate-900">
                  Sjukhus
                </label>
                <select
                  id="new-ward-hospital"
                  value={wardHospitalId}
                  onChange={e => setWardHospitalId(e.target.value)}
                  className={INPUT}
                >
                  {overview.hospitals.map(h => (
                    <option key={h.id} value={h.id}>{h.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="new-ward-name" className="block text-sm font-medium text-slate-900">
                  Avdelningens namn
                </label>
                <input
                  id="new-ward-name"
                  type="text"
                  required
                  maxLength={80}
                  placeholder="T.ex. Ortopedisk vårdenhet A"
                  value={wardName}
                  onChange={e => setWardName(e.target.value)}
                  className={INPUT}
                />
              </div>
            </div>

            <fieldset>
              <legend className="text-sm font-medium text-slate-900">Tillåtna mätningar på avdelningen</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {catalogModules.map(m => (
                  <label key={m.id} className={CHECK}>
                    <input
                      type="checkbox"
                      checked={wardModules.includes(m.id)}
                      onChange={e => {
                        const { checked } = e.target;
                        setWardModules(prev => (checked ? [...prev, m.id] : prev.filter(id => id !== m.id)));
                      }}
                      className="h-4 w-4 accent-teal-800"
                    />
                    {m.label}
                  </label>
                ))}
              </div>
            </fieldset>

            <button type="submit" disabled={wardModules.length === 0} className={`${PRIMARY_BUTTON} disabled:opacity-50`}>
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              Skapa avdelning
            </button>
          </form>

          {/* Filter per sjukhus */}
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrera på sjukhus">
            <button
              type="button"
              aria-pressed={wardFilterHospitalId === 'all'}
              onClick={() => setWardFilterHospitalId('all')}
              className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-sm font-semibold ${
                wardFilterHospitalId === 'all'
                  ? 'border-teal-800 bg-teal-50 text-teal-950'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              Alla sjukhus ({overview.wards.length})
            </button>
            {overview.hospitals.map(h => {
              const count = overview.wards.filter(w => w.hospitalId === h.id).length;
              const active = wardFilterHospitalId === h.id;
              return (
                <button
                  key={h.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setWardFilterHospitalId(h.id);
                    setWardHospitalId(h.id);
                  }}
                  className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-sm font-semibold ${
                    active
                      ? 'border-teal-800 bg-teal-50 text-teal-950'
                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  {h.name} ({count})
                </button>
              );
            })}
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100 text-slate-900">
                  <th scope="col" className="px-4 py-3 font-semibold">Avdelning</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Sjukhus</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Aktiverade mätningar</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">Åtgärd</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredWards.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-slate-700">
                      Inga avdelningar kopplade till valt sjukhus ännu.
                    </td>
                  </tr>
                ) : (
                  filteredWards.map(w => {
                    const userCount = overview.users.filter(u => u.wardId === w.id).length;
                    return (
                      <tr key={w.id}>
                        <th scope="row" className="px-4 py-3 font-semibold text-slate-950">{w.name}</th>
                        <td className="px-4 py-3 text-slate-800">
                          <select
                            aria-label={`Sjukhus för ${w.name}`}
                            value={w.hospitalId}
                            onChange={e => changeWardHospital(w, e.target.value)}
                            className="min-h-[36px] rounded-md border border-slate-400 bg-white px-2 py-1 text-sm text-slate-900"
                          >
                            {overview.hospitals.map(h => (
                              <option key={h.id} value={h.id}>{h.name}</option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            {catalogModules.map(m => {
                              const active = w.modules.includes(m.id);
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => toggleWardModule(w, m.id)}
                                  className={`min-h-[34px] rounded-md border px-2 py-1 text-xs font-semibold whitespace-nowrap ${
                                    active
                                      ? 'border-teal-800 bg-teal-50 text-teal-950'
                                      : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                                  }`}
                                >
                                  {active ? '✓ ' : ''}{m.label}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            disabled={userCount > 0}
                            title={userCount > 0 ? 'Ta bort konton kopplade till avdelningen först' : undefined}
                            onClick={() => setPendingDelete({ kind: 'ward', id: w.id, label: w.name })}
                            className={`${DANGER_OUTLINE_BUTTON} disabled:cursor-not-allowed disabled:opacity-50`}
                          >
                            <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                            Ta bort
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Vy 3: Användarkonton */}
      {section === 'users' && (
        <section aria-labelledby="admin-users" className={`${CARD} space-y-5`}>
          <div>
            <h2 id="admin-users" className="text-lg font-semibold text-slate-950">Användarkonton</h2>
            <p className="mt-1 text-sm text-slate-700">
              Skapa konton för enskilda avdelningar eller ytterligare administratörer, byt lösenord och ta bort konton.
            </p>
          </div>

          <form onSubmit={addUser} className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <p className="text-sm font-semibold text-slate-900">Skapa nytt användarkonto</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="new-user-name" className="block text-sm font-medium text-slate-900">
                  Användarnamn
                </label>
                <input
                  id="new-user-name"
                  type="text"
                  required
                  placeholder="t.ex. kirurgi-a"
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  className={INPUT}
                />
              </div>
              <div>
                <label htmlFor="new-user-password" className="block text-sm font-medium text-slate-900">
                  Lösenord (minst 6 tecken)
                </label>
                <input
                  id="new-user-password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  className={INPUT}
                />
              </div>
              <div>
                <label htmlFor="new-user-role" className="block text-sm font-medium text-slate-900">
                  Roll
                </label>
                <select
                  id="new-user-role"
                  value={role}
                  onChange={e => setRole(e.target.value as 'ward' | 'admin')}
                  className={INPUT}
                >
                  <option value="ward">Avdelningskonto</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              {role === 'ward' && (
                <div>
                  <label htmlFor="new-user-ward" className="block text-sm font-medium text-slate-900">
                    Avdelning
                  </label>
                  <select
                    id="new-user-ward"
                    value={userWardId}
                    onChange={e => setUserWardId(e.target.value)}
                    className={INPUT}
                  >
                    {overview.wards.map(w => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({hospitalById.get(w.hospitalId) ?? ''})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <button type="submit" className={PRIMARY_BUTTON}>
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              Skapa konto
            </button>
          </form>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100 text-slate-900">
                  <th scope="col" className="px-4 py-3 font-semibold">Användarnamn</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Roll</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Kopplad avdelning</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">Åtgärder</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {overview.users.map(u => (
                  <tr key={u.id}>
                    <th scope="row" className="px-4 py-3 font-semibold text-slate-950">
                      {u.username}
                      {u.id === currentUserId && <span className="ml-2 text-xs font-normal text-teal-900">(du)</span>}
                    </th>
                    <td className="px-4 py-3 text-slate-800">{u.role === 'admin' ? 'Admin' : 'Avdelning'}</td>
                    <td className="px-4 py-3 text-slate-800">
                      {u.ward ? `${u.ward.name} · ${u.ward.hospitalName}` : 'Alla sjukhus/avdelningar'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setPasswordTarget(u)}
                          className={SECONDARY_BUTTON}
                        >
                          <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
                          Byt lösenord
                        </button>
                        <button
                          type="button"
                          disabled={u.id === currentUserId}
                          onClick={() => setPendingDelete({ kind: 'user', id: u.id, label: u.username })}
                          className={`${DANGER_OUTLINE_BUTTON} disabled:cursor-not-allowed disabled:opacity-50`}
                        >
                          <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                          Ta bort
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Vy 4: Frågor och mätområden */}
      {section === 'catalog' && (
        <CatalogAdminView
          onCatalogChanged={next => {
            onCatalogChanged(next);
          }}
          onMessage={setMessage}
        />
      )}

      <AccessibleModal
        isOpen={pendingDelete !== null}
        title={`Ta bort ${pendingDelete?.label ?? ''}?`}
        description="Åtgärden går inte att ångra."
        onClose={closeDelete}
      >
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={closeDelete} className={SECONDARY_BUTTON}>Avbryt</button>
          <button type="button" onClick={confirmDelete} className={DANGER_BUTTON}>Ja, ta bort</button>
        </div>
      </AccessibleModal>

      <AccessibleModal
        isOpen={passwordTarget !== null}
        title={`Byt lösenord för ${passwordTarget?.username ?? ''}`}
        onClose={closePassword}
      >
        <form onSubmit={saveNewPassword} className="space-y-4">
          <div>
            <label htmlFor="reset-password-input" className="block text-sm font-semibold text-slate-900">
              Nytt lösenord (minst 6 tecken)
            </label>
            <input
              id="reset-password-input"
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              className={INPUT}
            />
          </div>
          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" onClick={closePassword} className={SECONDARY_BUTTON}>Avbryt</button>
            <button type="submit" className={PRIMARY_BUTTON}>Spara lösenord</button>
          </div>
        </form>
      </AccessibleModal>
    </div>
  );
}
