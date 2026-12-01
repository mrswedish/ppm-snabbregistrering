import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Plus } from 'lucide-react';
import { AdminView } from './components/AdminView';
import { DataView } from './components/DataView';
import { ADMIN_TAB, HeaderNav, TABS, type ActiveTab } from './components/HeaderNav';
import { KeyboardHelpModal } from './components/KeyboardHelpModal';
import { LoadErrorView } from './components/LoadErrorView';
import { LoginView } from './components/LoginView';
import { LostNotice } from './components/LostNotice';
import { NextPatientScreen } from './components/NextPatientScreen';
import { PatientListView } from './components/PatientListView';
import { PatientFlow, type FlowControl, type FlowView } from './components/PatientFlow';
import { ReportView } from './components/ReportView';
import { SetupView } from './components/SetupView';
import { MONTHS_SV, currentMonth, formatPeriod, moduleLabels } from './components/format';
import { PAGE_HEADING, PRIMARY_BUTTON, SECONDARY_BUTTON } from './components/styles';
import {
  fetchCatalogRequest, logoutRequest, probeAuthSession, type AuthSession, type AuthUser, type Organization,
} from './domain/authClient';
import { setActiveCatalog, type Catalog } from './domain/catalog';
import { patientChange, type PatientEdit } from './domain/edits';
import { connectServerStore, type ServerStore } from './domain/serverSync';
import { STORAGE_KEY, removePatient } from './domain/storage';
import { createStore, newPatientChange, type Change, type StoreState } from './domain/store';
import type { AppData, Settings } from './domain/types';

// window.localStorage hämtas vid varje anrop: redan åtkomsten kan kasta, och det
// fångas då av loadData och saveData.
const browserStorage = {
  getItem: (key: string) => window.localStorage.getItem(key),
  setItem: (key: string, value: string) => window.localStorage.setItem(key, value),
};

function alignSettingsToOrg(
  current: Settings | null,
  user: AuthUser | null,
  organization: Organization | null,
  useWardModules = false,
): Settings | null {
  if (user?.role === 'ward' && user.ward) {
    const { hospitalName, name, modules } = user.ward;
    const existingMonth = current?.datum && /^\d{4}-\d{2}/.test(current.datum)
      ? current.datum.slice(0, 7)
      : currentMonth();
    const keptModules = !useWardModules && current
      ? modules.filter(m => current.moduler.includes(m))
      : [];
    return {
      sjukhus: hospitalName,
      enhet: name,
      datum: existingMonth,
      moduler: keptModules.length > 0 ? keptModules : [...modules],
    };
  }
  if (current && organization && organization.hospitals.length > 0 && organization.wards.length > 0) {
    const hospital = organization.hospitals.find(h => h.name === current.sjukhus);
    const ward = hospital
      ? organization.wards.find(w => w.name === current.enhet && w.hospitalId === hospital.id)
      : undefined;
    if (!ward) return null;
    if (useWardModules && ward.modules.length > 0) {
      return { ...current, moduler: [...ward.modules] };
    }
  }
  return current;
}

type AuthMode = 'checking' | 'offline' | 'login' | 'authenticated';

export default function App() {
  const [store] = useState(() => createStore(browserStorage));
  const [state, setState] = useState<StoreState>(store.state);
  const serverRef = useRef<ServerStore | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode>(() =>
    typeof window !== 'undefined' && window.location.protocol === 'file:' ? 'offline' : 'checking',
  );
  const [user, setUser] = useState<AuthUser | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [catalogTick, setCatalogTick] = useState(0);

  const serverConnected = authMode === 'authenticated';

  const applyCatalog = useCallback((catalog: Catalog) => {
    setActiveCatalog(catalog);
    setCatalogTick(v => v + 1);
  }, []);

  const loadServerCatalog = useCallback(async () => {
    try {
      const { catalog } = await fetchCatalogRequest();
      applyCatalog(catalog);
    } catch {
      // Behåll befintlig katalog vid tillfälligt fel.
    }
  }, [applyCatalog]);

  const update = useCallback((change: Change) => {
    const next = serverRef.current ? serverRef.current.apply(change) : store.apply(change);
    setState(next);
    return next;
  }, [store]);
  const refresh = useCallback(() => {
    const next = serverRef.current ? serverRef.current.refresh() : store.refresh();
    setState(next);
    return next;
  }, [store]);

  const disconnectServer = useCallback(() => {
    serverRef.current?.dispose();
    serverRef.current = null;
  }, []);

  const refreshAuth = useCallback(async () => {
    const session = await probeAuthSession();
    if (!session) return;
    if (!session.authenticated || !session.user) {
      disconnectServer();
      setUser(null);
      setOrganization(null);
      setAuthMode('login');
      return;
    }
    setUser(session.user);
    setOrganization(session.organization);
    if (serverRef.current) {
      const next = serverRef.current.apply(current => {
        const aligned = alignSettingsToOrg(current.settings, session.user, session.organization, true);
        return JSON.stringify(aligned) === JSON.stringify(current.settings)
          ? current
          : { ...current, settings: aligned };
      });
      setState(next);
    }
  }, [disconnectServer]);

  const attachServer = useCallback(async (session: AuthSession) => {
    disconnectServer();
    if (!session.authenticated || !session.user) {
      setUser(null);
      setOrganization(null);
      setAuthMode('login');
      return;
    }
    setUser(session.user);
    setOrganization(session.organization);
    await loadServerCatalog();
    const connected = await connectServerStore(
      browserStorage,
      next => setState(next),
      {
        onConfigChange: () => { void refreshAuth(); },
        onCatalogChange: () => { void loadServerCatalog(); },
        onUnauthorized: () => {
          disconnectServer();
          setUser(null);
          setOrganization(null);
          setAuthMode('login');
        },
      },
    );
    if (!connected) {
      setAuthMode('login');
      return;
    }
    serverRef.current = connected;
    setAuthMode('authenticated');
    const next = connected.apply(current => {
      const aligned = alignSettingsToOrg(current.settings, session.user, session.organization, true);
      return JSON.stringify(aligned) === JSON.stringify(current.settings)
        ? current
        : { ...current, settings: aligned };
    });
    setState(next);
  }, [disconnectServer, loadServerCatalog, refreshAuth]);

  useEffect(() => {
    if (authMode === 'offline') return;
    let cancelled = false;
    void probeAuthSession().then(session => {
      if (cancelled) return;
      if (!session) {
        setAuthMode('offline');
        return;
      }
      if (!session.authenticated) {
        setAuthMode('login');
        return;
      }
      void attachServer(session);
    });
    return () => {
      cancelled = true;
      disconnectServer();
    };
  }, [attachServer, disconnectServer]);

  useEffect(() => {
    if (authMode !== 'offline') return;
    // key är null när en annan flik har rensat hela lagringen.
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) refresh();
    };
    window.addEventListener('storage', onStorage);
    // Fånga ändringar som gjordes innan lyssnaren fanns.
    refresh();
    return () => window.removeEventListener('storage', onStorage);
  }, [refresh, authMode]);

  const handleLogout = useCallback(async () => {
    try {
      await logoutRequest();
    } catch {
      // Ignorera nätverksfel vid utloggning.
    }
    disconnectServer();
    setUser(null);
    setOrganization(null);
    setAuthMode('login');
  }, [disconnectServer]);

  // Varna så länge något bara finns i den här fliken, även när lagringen inte går att läsa.
  const warnOnLeave = authMode !== 'login' && authMode !== 'checking' && (state.lost !== null || ('error' in state
    ? state.unsavedData !== null
    : state.unsaved || (!serverConnected && state.data.andringarSedanExport > 0 && state.data.patienter.length > 0)));

  useEffect(() => {
    if (!warnOnLeave) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [warnOnLeave]);

  if (authMode === 'checking') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-700">
        Ansluter…
      </div>
    );
  }

  if (authMode === 'login') {
    return <LoginView onLoggedIn={session => { void attachServer(session); }} />;
  }

  if ('error' in state) {
    return (
      <LoadErrorView
        raw={state.raw}
        error={state.error}
        unsaved={state.unsavedData}
        lost={state.lost}
        onReset={() => {
          const result = store.reset();
          setState(result.state);
          return result.saved;
        }}
      />
    );
  }

  return (
    <AppShell
      data={state.data}
      unsaved={state.unsaved}
      lost={state.lost}
      serverConnected={serverConnected}
      user={user}
      organization={organization}
      catalogTick={catalogTick}
      update={update}
      refresh={refresh}
      onLogout={handleLogout}
      onOrganizationChanged={() => { void refreshAuth(); }}
      onCatalogChanged={applyCatalog}
      onDismissLost={() => setState(store.acknowledgeLost())}
    />
  );
}

interface AppShellProps {
  data: AppData;
  unsaved: boolean;
  lost: AppData | null;
  serverConnected: boolean;
  user: AuthUser | null;
  organization: Organization | null;
  catalogTick: number;
  update(change: Change): StoreState;
  refresh(): StoreState;
  onLogout(): void;
  onOrganizationChanged(): void;
  onCatalogChanged(catalog: Catalog): void;
  onDismissLost(): void;
}

function AppShell({
  data, unsaved, lost, serverConnected, user, organization, catalogTick,
  update, refresh, onLogout, onOrganizationChanged, onCatalogChanged, onDismissLost,
}: AppShellProps) {
  void catalogTick;
  const [activeTab, setActiveTab] = useState<ActiveTab>('register');
  const [openId, setOpenId] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState<{ id: string; nummer: number } | null>(null);
  const [editingSettings, setEditingSettings] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const flowRef = useRef<FlowControl | null>(null);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== '?' || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      event.preventDefault();
      setHelpOpen(prev => !prev);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  /** Var den öppna patientens flöde stod när fliken byttes. */
  const [suspended, setSuspended] = useState<{ id: string; view: FlowView } | null>(null);

  // När innehållet byts efter ett val flyttas fokus till den nya rubriken.
  const moveFocus = useRef(false);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    document.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden]) h1')?.focus();
  });

  const openPatient = data.patienter.find(p => p.id === openId);

  /** Ger false om fliken inte byttes. */
  const selectTab = (tab: ActiveTab): boolean => {
    if (tab === activeTab) return true;
    // Det som står i den öppna frågan sparas först, precis som när man går till en annan fråga.
    if (activeTab === 'register' && openPatient && flowRef.current) {
      const view = flowRef.current.suspend();
      if (view === null) return false;
      setSuspended({ id: openPatient.id, view });
    }
    setActiveTab(tab);
    setEditingSettings(false);
    setJustSaved(null);
    // En borttagen patients meddelande ska inte ligga kvar.
    if (!openPatient) setOpenId(null);
    return true;
  };

  const show = (id: string | null) => {
    moveFocus.current = true;
    setActiveTab('register');
    setEditingSettings(false);
    setJustSaved(null);
    setSuspended(null);
    setOpenId(id);
  };

  const newPatient = () => {
    const created = newPatientChange();
    const next = update(created.change);
    const id = created.id();
    if (!('error' in next) && next.data.patienter.some(p => p.id === id)) show(id ?? null);
  };

  const saveSettings = (settings: Settings) => {
    update(current => ({ ...current, settings }));
    show(null);
  };

  const changeMonth = (month: string) => {
    update(current => (current.settings ? { ...current, settings: { ...current.settings, datum: month } } : current));
  };

  const changeWard = (sjukhus: string, enhet: string) => {
    update(current => {
      if (!current.settings) return current;
      const hosp = organization?.hospitals.find(h => h.name === sjukhus);
      const ward = hosp
        ? organization?.wards.find(w => w.hospitalId === hosp.id && w.name === enhet)
        : undefined;
      return {
        ...current,
        settings: {
          ...current.settings,
          sjukhus,
          enhet,
          moduler: ward && ward.modules.length > 0 ? [...ward.modules] : current.settings.moduler,
        },
      };
    });
  };

  const editSettings = (editing: boolean) => {
    moveFocus.current = true;
    setOpenId(null);
    setEditingSettings(editing);
  };

  const deletePatient = (id: string) => {
    moveFocus.current = true;
    update(current => removePatient(current, id));
    if (id === openId) setOpenId(null);
  };

  const renderRegister = () => {
    if (openPatient) {
      const id = openPatient.id;
      return (
        <PatientFlow
          key={id}
          patient={openPatient}
          initialView={suspended?.id === id ? suspended.view : undefined}
          controlRef={flowRef}
          allowedModules={user?.role === 'ward' ? user.ward?.modules : undefined}
          onChange={(edit: PatientEdit) => {
            const next = update(patientChange(id, edit));
            return 'error' in next ? undefined : next.data.patienter.find(p => p.id === id);
          }}
          onSaved={openNext => {
            if (openNext) {
              setJustSaved({ id: openPatient.id, nummer: openPatient.nummer });
              setOpenId(null);
              setSuspended(null);
            } else {
              show(null);
            }
          }}
          onClose={() => show(null)}
        />
      );
    }
    const { settings } = data;
    if (justSaved && settings) {
      const savedInPeriod = data.patienter.filter(
        p => p.status === 'sparad' && p.enhet === settings.enhet && p.datum.slice(0, 7) === settings.datum.slice(0, 7),
      ).length;
      const draftsCount = data.patienter.filter(p => p.status === 'utkast').length;
      return (
        <NextPatientScreen
          savedNumber={justSaved.nummer}
          nextNumber={data.nastaNummer}
          settings={settings}
          savedInPeriod={savedInPeriod}
          draftsCount={draftsCount}
          onChangeMonth={changeMonth}
          onStartNext={() => {
            setJustSaved(null);
            newPatient();
          }}
          onReopenSaved={() => show(justSaved.id)}
          onHome={() => show(null)}
        />
      );
    }
    const missing = openId !== null && (
      <p role="alert" className="rounded-lg border border-amber-800 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950">
        Patienten finns inte längre. Den kan ha tagits bort i en annan flik.
      </p>
    );
    if (!settings || editingSettings) {
      return (
        <div className="space-y-4">
          {missing}
          <h1 tabIndex={-1} className={PAGE_HEADING}>
            {settings ? 'Ändra inställningar' : 'Starta en mätning'}
          </h1>
          <p className="text-sm text-slate-700">
            {settings
              ? 'Ändringen gäller nya patienter. Redan påbörjade patienter ändras inte.'
              : 'Valen sparas och används för varje ny patient.'}
          </p>
          {settings && (
            <button type="button" onClick={() => editSettings(false)} className={SECONDARY_BUTTON}>
              Avbryt
            </button>
          )}
          <SetupView
            initial={settings}
            onStart={saveSettings}
            organization={organization}
            lockedWard={user?.role === 'ward' ? user.ward : null}
          />
        </div>
      );
    }
    const activeMonth = /^\d{4}-\d{2}/.test(settings.datum) ? settings.datum.slice(0, 7) : currentMonth();
    const activeYear = Number(activeMonth.slice(0, 4));
    const nowYear = new Date().getFullYear();
    const years = [...new Set([nowYear - 1, nowYear, nowYear + 1, activeYear])].sort((a, b) => a - b);
    const savedInPeriod = data.patienter.filter(
      p => p.status === 'sparad' && p.enhet === settings.enhet && p.datum.slice(0, 7) === activeMonth,
    ).length;
    const drafts = data.patienter.filter(p => p.status === 'utkast');
    return (
      <div className="space-y-6">
        {missing}
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h1 tabIndex={-1} className={PAGE_HEADING}>Registrering</h1>
          <p className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-900 tabular-nums">
            <strong className="text-teal-900">{savedInPeriod} sparade</strong>
            <span aria-hidden="true">·</span>
            <strong className={drafts.length > 0 ? 'text-amber-900' : 'text-slate-700'}>
              {drafts.length} påbörjade
            </strong>
            <span aria-hidden="true">·</span>
            <span className="text-slate-700">{moduleLabels(settings.moduler)}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-300 bg-white p-4">
          <span className="text-sm font-semibold text-slate-900">Mätmånad:</span>
          <select
            aria-label="Mätmånad"
            value={activeMonth.slice(5, 7)}
            onChange={e => changeMonth(`${activeMonth.slice(0, 4)}-${e.target.value}`)}
            className="min-h-[44px] rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-medium text-slate-950 capitalize"
          >
            {MONTHS_SV.map((label, i) => {
              const code = String(i + 1).padStart(2, '0');
              return <option key={code} value={code}>{label}</option>;
            })}
          </select>
          <select
            aria-label="Mätår"
            value={activeMonth.slice(0, 4)}
            onChange={e => changeMonth(`${e.target.value}-${activeMonth.slice(5, 7)}`)}
            className="min-h-[44px] rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-medium text-slate-950 tabular-nums"
          >
            {years.map(y => <option key={y} value={String(y)}>{y}</option>)}
          </select>
          <div className="flex flex-wrap gap-3 sm:ml-auto">
            <button type="button" onClick={newPatient} className={PRIMARY_BUTTON}>
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              Ny patient (Patient {data.nastaNummer})
            </button>
            <button type="button" onClick={() => editSettings(true)} className={SECONDARY_BUTTON}>
              Ändra inställningar
            </button>
          </div>
        </div>
        <section aria-labelledby="drafts-heading" className="space-y-3">
          <h2 id="drafts-heading" className="text-lg font-semibold text-slate-950">Påbörjade patienter</h2>
          <PatientListView
            patienter={drafts}
            onOpen={show}
            onDelete={deletePatient}
          />
        </section>
      </div>
    );
  };

  const renderTab = (tab: ActiveTab) => {
    switch (tab) {
      case 'register':
        return renderRegister();
      case 'patients':
        return (
          <div className="space-y-4">
            <h1 tabIndex={-1} className={PAGE_HEADING}>Patienter</h1>
            <PatientListView patienter={data.patienter} onOpen={show} onDelete={deletePatient} />
          </div>
        );
      case 'report':
        return <ReportView patienter={data.patienter} />;
      case 'data':
        return <DataView data={data} update={update} refresh={refresh} />;
      case 'admin':
        return user?.role === 'admin'
          ? (
            <AdminView
              currentUserId={user.id}
              onOrganizationChanged={onOrganizationChanged}
              onCatalogChanged={onCatalogChanged}
            />
          )
          : null;
    }
  };

  const visibleTabs = user?.role === 'admin' ? [...TABS, ADMIN_TAB] : TABS;
  const activeContext = openPatient
    ? { sjukhus: openPatient.sjukhus, enhet: openPatient.enhet, datum: openPatient.datum }
    : data.settings
      ? { sjukhus: data.settings.sjukhus, enhet: data.settings.enhet, datum: data.settings.datum }
      : null;

  const canSwitchWard = user?.role !== 'ward';

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-950">
      <a href="#main-content" className="skip-link">Hoppa till huvudinnehåll</a>
      <HeaderNav
        activeTab={activeTab}
        onSelectTab={selectTab}
        user={user}
        organization={organization}
        onLogout={onLogout}
        onOpenHelp={() => setHelpOpen(true)}
        activeContext={activeContext}
        canSwitchWard={canSwitchWard}
        onChangeMonth={!openPatient && data.settings ? changeMonth : undefined}
        onChangeWard={!openPatient && data.settings ? changeWard : undefined}
      />
      <KeyboardHelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-8"
      >
        <div aria-live="assertive">
          {lost && (
            <LostNotice
              lost={lost}
              onDismiss={() => {
                moveFocus.current = true;
                onDismissLost();
              }}
            />
          )}
          {unsaved && (
            <div className="no-print mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-rose-800 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-950">
              <AlertTriangle className="h-5 w-5 shrink-0 text-rose-800" aria-hidden="true" />
              <p className="min-w-0 flex-1">
                {serverConnected
                  ? 'De senaste ändringarna kunde inte sparas till servern. Stäng inte fliken och ladda inte om sidan.'
                  : 'De senaste ändringarna kunde inte sparas i webbläsaren. Stäng inte fliken och ladda inte om sidan.'}
              </p>
              <button type="button" onClick={() => refresh()} className={SECONDARY_BUTTON}>
                Försök spara igen
              </button>
            </div>
          )}
        </div>

        {visibleTabs.map(tab => (
          <div
            key={tab.id}
            id={`panel-${tab.id}`}
            role="tabpanel"
            aria-labelledby={`tab-${tab.id}`}
            hidden={tab.id !== activeTab}
          >
            {tab.id === activeTab && renderTab(tab.id)}
          </div>
        ))}
      </main>

      <footer className="no-print border-t border-slate-300 bg-white">
        <p className="mx-auto max-w-[1440px] px-4 py-4 text-xs text-slate-700 sm:px-6 lg:px-8">
          {serverConnected
            ? 'Ansluten till lokal server (flatfile) · Flera användare kan registrera samtidigt. Skriv aldrig namn, personnummer, rum eller säng.'
            : 'Allt sparas bara i den här webbläsaren. Skriv aldrig namn, personnummer, rum eller säng.'}
        </p>
      </footer>
    </div>
  );
}
