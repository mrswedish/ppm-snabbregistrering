import { describe, expect, test } from 'vitest';
import { applyPendingToServerData, diffPatients } from '../src/domain/serverSync';
import { emptyData } from '../src/domain/storage';
import type { AppData, Patient, Settings } from '../src/domain/types';

const settings: Settings = {
  sjukhus: 'Sjukhus C',
  enhet: 'Kirurgisk vårdavdelning',
  datum: '2026-11-26',
  moduler: ['fall'],
};

function pat(id: string, nummer: number, extra: Partial<Patient> = {}): Patient {
  const now = '2026-11-26T10:00:00.000Z';
  return {
    ...settings,
    id,
    nummer,
    status: 'utkast',
    svar: {},
    skapad: now,
    andrad: now,
    ...extra,
  };
}

describe('diffPatients', () => {
  test('hittar nya, ändrade och borttagna patienter', () => {
    const a = pat('a', 1);
    const b = pat('b', 2);
    const aEdited = pat('a', 1, { status: 'sparad' });
    const c = pat('c', 3);

    const diff = diffPatients([a, b], [aEdited, c]);
    expect(diff.upsert).toEqual([aEdited, c]);
    expect(diff.remove).toEqual(['b']);
  });
});

describe('applyPendingToServerData', () => {
  test('bevarar lokala osparade ändringar och inställningar ovanpå serverdata', () => {
    const serverData: AppData = {
      ...emptyData(),
      patienter: [pat('other-user', 1)],
      nastaNummer: 2,
    };
    const localPending = pat('my-new', 1, { svar: { F1: { kind: 'choice', value: 'ja' } } });

    const merged = applyPendingToServerData(
      serverData,
      new Map([['my-new', localPending]]),
      new Set(),
      { settings, andringarSedanExport: 1, senasteExport: null },
    );

    expect(merged.settings).toEqual(settings);
    expect(merged.patienter.map(p => [p.id, p.nummer])).toEqual([
      ['other-user', 1],
      ['my-new', 2],
    ]);
    expect(merged.nastaNummer).toBe(3);
  });
});
