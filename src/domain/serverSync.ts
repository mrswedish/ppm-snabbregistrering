// Synkronisering mot den lokala webbservern (flatfile).
// Varje webbläsare behåller sina egna inställningar (sjukhus/enhet/datum/områden) lokalt,
// medan patienter och patientnummer delas i realtid mellan alla anslutna användare.
import { emptyData, parseAppData } from './storage';
import type { Change, StoreState } from './store';
import type { AppData, Patient, Settings } from './types';

export const SERVER_LOCAL_KEY = 'ppm_snabbregistrering_server_local_v1';

export interface LocalMeta {
  settings: Settings | null;
  andringarSedanExport: number;
  senasteExport: string | null;
}

export interface SyncPayload {
  upsert: Patient[];
  remove: string[];
}

export function diffPatients(before: Patient[], after: Patient[]): SyncPayload {
  const beforeById = new Map(before.map(p => [p.id, p]));
  const afterIds = new Set(after.map(p => p.id));

  const remove = before.filter(p => !afterIds.has(p.id)).map(p => p.id);
  const upsert = after.filter(p => {
    const prev = beforeById.get(p.id);
    return !prev || JSON.stringify(prev) !== JSON.stringify(p);
  });

  return { upsert, remove };
}

/**
 * Kombinerar serverns senaste data med lokala ändringar som ännu inte hunnit sparas
 * samt webbläsarens egna inställningar.
 */
export function applyPendingToServerData(
  serverData: AppData,
  pendingUpsert: ReadonlyMap<string, Patient>,
  pendingRemove: ReadonlySet<string>,
  localMeta: LocalMeta,
): AppData {
  const patienter = serverData.patienter.filter(p => !pendingRemove.has(p.id));
  const indexById = new Map(patienter.map((p, i) => [p.id, i]));
  const taken = new Set(patienter.map(p => p.nummer));
  let free = serverData.nastaNummer;

  for (const pending of pendingUpsert.values()) {
    const index = indexById.get(pending.id);
    if (index !== undefined) {
      patienter[index] = { ...pending, nummer: patienter[index].nummer };
      continue;
    }
    let { nummer } = pending;
    if (taken.has(nummer)) {
      while (taken.has(free)) free++;
      nummer = free;
    }
    taken.add(nummer);
    indexById.set(pending.id, patienter.length);
    patienter.push({ ...pending, nummer });
  }

  const nastaNummer = patienter.reduce(
    (max, p) => Math.max(max, p.nummer + 1),
    serverData.nastaNummer,
  );

  return {
    schema: 'ppm-snabb/1',
    settings: localMeta.settings,
    patienter,
    nastaNummer,
    andringarSedanExport: localMeta.andringarSedanExport,
    senasteExport: localMeta.senasteExport,
  };
}

function loadLocalMeta(storage: Pick<Storage, 'getItem'>): LocalMeta {
  try {
    const raw = storage.getItem(SERVER_LOCAL_KEY);
    if (!raw) return { settings: null, andringarSedanExport: 0, senasteExport: null };
    const parsed = JSON.parse(raw);
    const check = parseAppData({ ...emptyData(), ...parsed, patienter: [], nastaNummer: 1 });
    if (check.ok) {
      return {
        settings: check.data.settings,
        andringarSedanExport: check.data.andringarSedanExport,
        senasteExport: check.data.senasteExport,
      };
    }
  } catch {
    // Ignorera trasig lokal metadata och börja med tomma inställningar.
  }
  return { settings: null, andringarSedanExport: 0, senasteExport: null };
}

function saveLocalMeta(storage: Pick<Storage, 'setItem'>, meta: LocalMeta): void {
  try {
    storage.setItem(SERVER_LOCAL_KEY, JSON.stringify(meta));
  } catch {
    // Lokal lagring kan vara blockerad; patientdatan sparas ändå på servern.
  }
}

export interface ServerStore {
  state(): StoreState;
  apply(change: Change): StoreState;
  refresh(): StoreState;
  dispose(): void;
}

export interface ConnectOptions {
  onConfigChange?: () => void;
  onCatalogChange?: () => void;
  onUnauthorized?: () => void;
}

/**
 * Försöker ansluta till `/api/data`. Returnerar en ServerStore om servern svarar,
 * annars null (t.ex. när appen öppnas via file:// eller statisk webbserver utan API).
 */
export async function connectServerStore(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  onState: (state: StoreState) => void,
  options: ConnectOptions = {},
): Promise<ServerStore | null> {
  if (typeof window !== 'undefined' && window.location.protocol === 'file:') return null;

  let initialData: AppData;
  let lastDataVersion: number | null = null;
  let lastConfigVersion: number | null = null;
  let lastCatalogVersion: number | null = null;
  try {
    const res = await fetch('./api/data', { cache: 'no-store' });
    if (res.status === 401) {
      options.onUnauthorized?.();
      return null;
    }
    if (!res.ok) return null;
    const json = await res.json();
    const parsed = parseAppData(json?.data);
    if (!parsed.ok) return null;
    initialData = parsed.data;
    if (typeof json?.version === 'number') lastDataVersion = json.version;
  } catch {
    return null;
  }

  let serverData = initialData;
  let localMeta = loadLocalMeta(storage);
  const pendingUpsert = new Map<string, Patient>();
  const pendingRemove = new Set<string>();
  let inFlight = false;
  let syncError = false;
  let disposed = false;

  const buildState = () => ({
    ok: true as const,
    data: applyPendingToServerData(serverData, pendingUpsert, pendingRemove, localMeta),
    unsaved: syncError,
    lost: null,
  });

  const emit = () => {
    if (!disposed) onState(buildState());
  };

  async function pull() {
    if (disposed) return;
    try {
      const res = await fetch('./api/data', { cache: 'no-store' });
      if (res.status === 401) {
        options.onUnauthorized?.();
        return;
      }
      if (!res.ok) return;
      const json = await res.json();
      const parsed = parseAppData(json?.data);
      if (!parsed.ok) return;
      serverData = parsed.data;
      if (typeof json?.version === 'number') lastDataVersion = json.version;
      emit();
    } catch {
      // Tillfälligt nätverksfel; nästa versionskontroll eller sparning försöker igen.
    }
  }

  async function flush() {
    if (disposed || inFlight) return;
    if (pendingUpsert.size === 0 && pendingRemove.size === 0) {
      if (syncError) {
        syncError = false;
        emit();
      }
      return;
    }

    inFlight = true;
    const sentUpsert = new Map(pendingUpsert);
    const sentRemove = new Set(pendingRemove);

    try {
      const res = await fetch('./api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          upsert: [...sentUpsert.values()],
          remove: [...sentRemove],
        }),
      });
      if (res.status === 401) {
        options.onUnauthorized?.();
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const parsed = parseAppData(json?.data);
      if (!parsed.ok) throw new Error(parsed.error);

      serverData = parsed.data;
      if (typeof json?.version === 'number') lastDataVersion = json.version;
      for (const [id, sent] of sentUpsert) {
        if (pendingUpsert.get(id) === sent) pendingUpsert.delete(id);
      }
      for (const id of sentRemove) {
        pendingRemove.delete(id);
      }
      syncError = false;
      emit();
    } catch {
      syncError = true;
      emit();
    } finally {
      inFlight = false;
      if (!disposed && !syncError && (pendingUpsert.size > 0 || pendingRemove.size > 0)) {
        void flush();
      }
    }
  }

  // Lättviktig versionspolling (ersätter långlivad SSE som kan låsa delade webbhotell/Passenger).
  let polling = false;
  async function checkVersion() {
    if (disposed || polling || inFlight) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    polling = true;
    try {
      const res = await fetch('./api/version', { cache: 'no-store' });
      if (res.status === 401) {
        options.onUnauthorized?.();
        return;
      }
      if (!res.ok) return;
      const v = await res.json();
      if (typeof v?.dataVersion === 'number' && lastDataVersion !== null && v.dataVersion !== lastDataVersion) {
        void pull();
      }
      if (typeof v?.dataVersion === 'number') lastDataVersion = v.dataVersion;

      if (typeof v?.configVersion === 'number') {
        if (lastConfigVersion !== null && v.configVersion !== lastConfigVersion) {
          options.onConfigChange?.();
        }
        lastConfigVersion = v.configVersion;
      }
      if (typeof v?.catalogVersion === 'number') {
        if (lastCatalogVersion !== null && v.catalogVersion !== lastCatalogVersion) {
          options.onCatalogChange?.();
        }
        lastCatalogVersion = v.catalogVersion;
      }
    } catch {
      // Tillfälligt nätverksfel; nästa poll försöker igen.
    } finally {
      polling = false;
    }
  }

  const pollTimer = typeof window !== 'undefined'
    ? window.setInterval(() => {
        if (pendingUpsert.size > 0 || pendingRemove.size > 0) void flush();
        else void checkVersion();
      }, 5000)
    : null;

  const onFocus = () => {
    if (pendingUpsert.size > 0 || pendingRemove.size > 0) void flush();
    else void checkVersion();
  };
  const onVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') onFocus();
  };
  if (typeof window !== 'undefined') window.addEventListener('focus', onFocus);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);

  return {
    state: buildState,
    apply(change: Change): StoreState {
      const before = buildState().data;
      const after = change(before);
      if (after === before) return buildState();

      localMeta = {
        settings: after.settings,
        andringarSedanExport: after.andringarSedanExport,
        senasteExport: after.senasteExport,
      };
      saveLocalMeta(storage, localMeta);

      const { upsert, remove } = diffPatients(before.patienter, after.patienter);
      for (const id of remove) {
        pendingUpsert.delete(id);
        pendingRemove.add(id);
      }
      for (const patient of upsert) {
        pendingRemove.delete(patient.id);
        pendingUpsert.set(patient.id, patient);
      }

      if (upsert.length > 0 || remove.length > 0) {
        void flush();
      }
      return buildState();
    },
    refresh(): StoreState {
      if (pendingUpsert.size > 0 || pendingRemove.size > 0) void flush();
      else void pull();
      return buildState();
    },
    dispose() {
      disposed = true;
      if (pollTimer !== null && typeof window !== 'undefined') window.clearInterval(pollTimer);
      if (typeof window !== 'undefined') window.removeEventListener('focus', onFocus);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
