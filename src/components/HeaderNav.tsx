import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Building2, Calendar, ChevronDown, HelpCircle, Hospital, LogOut, Plus } from 'lucide-react';
import type { AuthUser, Organization } from '../domain/authClient';
import { ENHETER, SJUKHUS } from '../domain/catalog';
import { currentMonth, formatPeriod, MONTHS_SV } from './format';

export type ActiveTab = 'patients' | 'report' | 'data' | 'admin';

export const TABS: { id: ActiveTab; label: string }[] = [
  { id: 'patients', label: 'Registrerade' },
  { id: 'report', label: 'Sammanställning' },
  { id: 'data', label: 'Data' },
];

export const ADMIN_TAB: { id: ActiveTab; label: string } = { id: 'admin', label: 'Admin' };

/** Avdelningskonton ser enbart Registrerade och Sammanställning; admin och offline-läge ser även Data. */
export function visibleTabsFor(user?: AuthUser | null): { id: ActiveTab; label: string }[] {
  if (user?.role === 'ward') return TABS.filter(t => t.id !== 'data');
  return user?.role === 'admin' ? [...TABS, ADMIN_TAB] : TABS;
}

export interface HeaderContext {
  sjukhus: string;
  enhet: string;
  datum: string;
}

interface HeaderNavProps {
  activeTab: ActiveTab;
  /** Ger false när fliken inte kunde bytas, till exempel för att en text måste ändras först. */
  onSelectTab(tab: ActiveTab): boolean;
  user?: AuthUser | null;
  organization?: Organization | null;
  onLogout?(): void;
  onOpenHelp?(): void;
  /** Aktiv avdelning/sjukhus som registreringen gäller. */
  activeContext?: HeaderContext | null;
  /** True när användaren kan byta sjukhus/avdelning direkt i banderollen (admin eller offline). */
  canSwitchWard?: boolean;
  onChangeMonth?(month: string): void;
  onChangeWard?(sjukhus: string, enhet: string): void;
  /** Visar "+ Ny registrering" i kontextbanderollen (döljs under aktivt frågeflöde). */
  onNewRegistration?(): void;
}

export function HeaderNav({
  activeTab,
  onSelectTab,
  user,
  organization,
  onLogout,
  onOpenHelp,
  activeContext,
  canSwitchWard = false,
  onChangeMonth,
  onChangeWard,
  onNewRegistration,
}: HeaderNavProps) {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const bannerRef = useRef<HTMLDivElement | null>(null);
  const [openMenu, setOpenMenu] = useState<'month' | 'ward' | null>(null);
  const [pickerYear, setPickerYear] = useState<number>(() => new Date().getFullYear());
  const visibleTabs = visibleTabsFor(user);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (event: MouseEvent) => {
      if (bannerRef.current && !bannerRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = {
      ArrowRight: (index + 1) % visibleTabs.length,
      ArrowLeft: (index - 1 + visibleTabs.length) % visibleTabs.length,
      Home: 0,
      End: visibleTabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    if (onSelectTab(visibleTabs[next].id)) tabRefs.current[next]?.focus();
  };

  const activePeriod = activeContext?.datum && /^\d{4}-\d{2}/.test(activeContext.datum)
    ? activeContext.datum.slice(0, 7)
    : currentMonth();

  const toggleMonthMenu = () => {
    if (!onChangeMonth) return;
    if (openMenu === 'month') {
      setOpenMenu(null);
      return;
    }
    const y = Number(activePeriod.slice(0, 4));
    if (Number.isFinite(y)) setPickerYear(y);
    setOpenMenu('month');
  };

  const toggleWardMenu = () => {
    if (!canSwitchWard || !onChangeWard) return;
    setOpenMenu(prev => (prev === 'ward' ? null : 'ward'));
  };

  // Bygg sjukhus -> avdelningar för snabbväljaren.
  const hospitalGroups: { hospital: string; wards: string[] }[] = organization && organization.hospitals.length > 0
    ? organization.hospitals.map(h => ({
        hospital: h.name,
        wards: organization.wards.filter(w => w.hospitalId === h.id).map(w => w.name),
      }))
    : SJUKHUS.map(hospital => ({
        hospital,
        wards: ENHETER.flatMap(g => g.namn),
      }));

  return (
    <header className="border-b border-slate-300 bg-white">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <p className="font-display text-base font-bold tracking-tight whitespace-nowrap text-slate-950 lg:text-lg">
            PPM snabbregistrering
          </p>
          <nav aria-label="Huvudnavigering" className="min-w-0">
            <div role="tablist" aria-label="Arbetsytor" className="flex flex-wrap items-center gap-1">
              {visibleTabs.map((tab, index) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    ref={element => { tabRefs.current[index] = element; }}
                    type="button"
                    role="tab"
                    id={`tab-${tab.id}`}
                    aria-selected={selected}
                    aria-controls={`panel-${tab.id}`}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => onSelectTab(tab.id)}
                    onKeyDown={event => handleKeyDown(event, index)}
                    className={`min-h-[44px] shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors ${
                      selected
                        ? 'bg-teal-50 text-teal-900 underline decoration-2 underline-offset-8'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </nav>
        </div>

        <div className="flex items-center gap-2.5 text-sm text-slate-800">
          {onOpenHelp && (
            <button
              type="button"
              onClick={onOpenHelp}
              aria-label="Hjälp och tangentbordsgenvägar"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-400 bg-slate-50 px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-slate-900 hover:bg-slate-100 hover:text-slate-950 sm:text-sm"
            >
              <HelpCircle className="h-4 w-4 shrink-0 text-teal-800" aria-hidden="true" />
              Hjälp
            </button>
          )}
          {user && onLogout && (
            <>
              <span className="whitespace-nowrap text-xs text-slate-700 sm:text-sm">
                <strong className="font-semibold text-slate-950">{user.username}</strong>
                {user.role === 'admin' ? ' (Admin)' : ''}
              </span>
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-400 bg-white px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-slate-900 hover:bg-slate-100 sm:text-sm"
              >
                <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                Logga ut
              </button>
            </>
          )}
        </div>
      </div>

      {activeContext && (
        <div
          ref={bannerRef}
          aria-label="Aktiv mätkontext"
          className="no-print border-t border-teal-950/20 bg-teal-900 text-white shadow-inner"
        >
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              {/* Sjukhus & Avdelning */}
              <div className="relative">
                {canSwitchWard && onChangeWard ? (
                  <button
                    type="button"
                    onClick={toggleWardMenu}
                    aria-expanded={openMenu === 'ward'}
                    aria-haspopup="dialog"
                    className="group inline-flex min-h-[44px] flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-xl border border-white/25 bg-white/10 px-3.5 py-1.5 text-left transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    <span className="inline-flex items-center gap-1.5 text-sm font-bold text-white sm:text-base">
                      <Hospital className="h-4 w-4 shrink-0 text-teal-200" aria-hidden="true" />
                      {activeContext.sjukhus}
                    </span>
                    <span aria-hidden="true" className="text-teal-300/70">·</span>
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-50 sm:text-base">
                      <Building2 className="h-4 w-4 shrink-0 text-teal-200" aria-hidden="true" />
                      {activeContext.enhet}
                    </span>
                    <ChevronDown className={`h-4 w-4 shrink-0 text-teal-200 transition-transform ${openMenu === 'ward' ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </button>
                ) : (
                  <div className="inline-flex min-h-[40px] flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-xl bg-white/10 px-3.5 py-1.5">
                    <span className="inline-flex items-center gap-1.5 text-sm font-bold text-white sm:text-base">
                      <Hospital className="h-4 w-4 shrink-0 text-teal-200" aria-hidden="true" />
                      {activeContext.sjukhus}
                    </span>
                    <span aria-hidden="true" className="text-teal-300/70">·</span>
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-50 sm:text-base">
                      <Building2 className="h-4 w-4 shrink-0 text-teal-200" aria-hidden="true" />
                      {activeContext.enhet}
                    </span>
                  </div>
                )}

                {openMenu === 'ward' && canSwitchWard && onChangeWard && (
                  <div
                    role="dialog"
                    aria-label="Byt sjukhus och avdelning"
                    className="absolute left-0 top-full z-40 mt-2 w-80 max-w-[92vw] rounded-xl border border-slate-300 bg-white p-3 text-slate-900 shadow-xl"
                  >
                    <p className="mb-2 px-1 text-xs font-bold uppercase tracking-wider text-slate-600">
                      Byt sjukhus &amp; avdelning
                    </p>
                    <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                      {hospitalGroups.map(group => (
                        <div key={group.hospital}>
                          <p className="px-1.5 py-0.5 text-xs font-bold text-teal-900">{group.hospital}</p>
                          <div className="mt-1 space-y-1">
                            {group.wards.map(wardName => {
                              const selected = activeContext.sjukhus === group.hospital && activeContext.enhet === wardName;
                              return (
                                <button
                                  key={`${group.hospital}::${wardName}`}
                                  type="button"
                                  onClick={() => {
                                    onChangeWard(group.hospital, wardName);
                                    setOpenMenu(null);
                                  }}
                                  className={`flex w-full min-h-[38px] items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-sm font-medium transition-colors ${
                                    selected
                                      ? 'bg-teal-700 font-semibold text-white'
                                      : 'text-slate-800 hover:bg-teal-50 hover:text-teal-950'
                                  }`}
                                >
                                  <span>{wardName}</span>
                                  {selected && <span className="text-xs opacity-90">Aktiv</span>}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Mätmånad */}
              <div className="relative">
                {onChangeMonth ? (
                  <button
                    type="button"
                    onClick={toggleMonthMenu}
                    aria-expanded={openMenu === 'month'}
                    aria-haspopup="dialog"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/30 bg-white px-3.5 py-1.5 text-sm font-bold text-teal-950 shadow-sm transition-colors hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:text-base"
                  >
                    <Calendar className="h-4 w-4 shrink-0 text-teal-800" aria-hidden="true" />
                    <span className="capitalize tabular-nums">{formatPeriod(activeContext.datum)}</span>
                    <ChevronDown className={`h-4 w-4 shrink-0 text-teal-700 transition-transform ${openMenu === 'month' ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </button>
                ) : (
                  <div className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-white/15 px-3.5 py-1.5 text-sm font-bold text-white sm:text-base">
                    <Calendar className="h-4 w-4 shrink-0 text-teal-200" aria-hidden="true" />
                    <span className="capitalize tabular-nums">{formatPeriod(activeContext.datum)}</span>
                  </div>
                )}

                {openMenu === 'month' && onChangeMonth && (
                  <div
                    role="dialog"
                    aria-label="Välj mätmånad"
                    className="absolute left-0 top-full z-40 mt-2 w-72 rounded-xl border border-slate-300 bg-white p-3 text-slate-900 shadow-xl"
                  >
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setPickerYear(y => y - 1)}
                        className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg border border-slate-300 bg-slate-50 text-sm font-bold text-slate-800 hover:bg-slate-100"
                        aria-label="Föregående år"
                      >
                        ←
                      </button>
                      <span className="font-display text-base font-bold tabular-nums text-slate-950">
                        {pickerYear}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPickerYear(y => y + 1)}
                        className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg border border-slate-300 bg-slate-50 text-sm font-bold text-slate-800 hover:bg-slate-100"
                        aria-label="Nästa år"
                      >
                        →
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {MONTHS_SV.map((label, idx) => {
                        const value = `${pickerYear}-${String(idx + 1).padStart(2, '0')}`;
                        const selected = value === activePeriod;
                        return (
                          <button
                            key={value}
                            type="button"
                            onClick={() => {
                              onChangeMonth(value);
                              setOpenMenu(null);
                            }}
                            className={`min-h-[36px] rounded-lg px-2 py-1 text-xs font-semibold capitalize transition-colors ${
                              selected
                                ? 'bg-teal-700 text-white'
                                : 'bg-slate-50 text-slate-800 hover:bg-teal-50 hover:text-teal-950'
                            }`}
                          >
                            {label.slice(0, 3)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {onNewRegistration && (
              <button
                type="button"
                onClick={onNewRegistration}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border border-white/30 bg-white px-4 py-1.5 text-sm font-bold text-teal-950 shadow-sm transition-colors hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:text-base"
              >
                <Plus className="h-4 w-4 shrink-0 stroke-[2.5] text-teal-800" aria-hidden="true" />
                Ny registrering
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
