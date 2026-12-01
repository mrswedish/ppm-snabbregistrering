import { describe, expect, test } from 'vitest';
import { buildDashboard } from '../src/domain/dashboard';
import { createDemoData } from '../src/domain/demo';
import type { Answer, ModuleId, Patient } from '../src/domain/types';

const c = (value: string): Answer => ({ kind: 'choice', value });
const m = (...values: string[]): Answer => ({ kind: 'multi', values });

function makePatient(
  id: string,
  nummer: number,
  moduler: ModuleId[],
  svar: Patient['svar'],
  extra: Partial<Patient> = {},
): Patient {
  const now = '2026-11-26T10:00:00.000Z';
  return {
    id,
    nummer,
    status: 'sparad',
    sjukhus: 'Sjukhus A',
    enhet: 'Medicinsk vårdenhet',
    datum: '2026-11-26',
    moduler,
    svar,
    skapad: now,
    andrad: now,
    ...extra,
  };
}

describe('buildDashboard', () => {
  test('beräknar KPI:er, jämförelse och topplista för Fall', () => {
    const p1 = makePatient('a', 1, ['fall'], {
      F1: c('ja'), F2: c('ja'), F3: c('ja'), F5: c('ja_avd'),
      F6: m('sockor', 'bottenlage'), F7: c('ja'),
    });
    const p2 = makePatient('b', 2, ['fall'], {
      F1: c('nej'), F5: c('nej'), F6: m('sockor'), F7: c('nej'),
    });
    const draft = makePatient('c', 3, ['fall'], { F1: c('ja') }, { status: 'utkast' });

    const dash = buildDashboard([p1, p2, draft], 'enhet', 'fall');
    expect(dash.saved).toBe(2);
    expect(dash.drafts).toBe(1);
    expect(dash.kpis.find(k => k.id === 'f1')).toMatchObject({ antal: 1, bas: 2, procent: 50 });
    expect(dash.kpis.find(k => k.id === 'f3')).toMatchObject({ antal: 1, bas: 1, procent: 100 });
    expect(dash.kpis.find(k => k.id === 'f5')).toMatchObject({ antal: 1, bas: 2, procent: 50 });
    expect(dash.topItems[0]).toMatchObject({ label: 'Antihalksockor/skor', antal: 2, bas: 2, procent: 100 });
    expect(dash.topItems[1]).toMatchObject({ label: 'Säng i bottenläge', antal: 1, bas: 2, procent: 50 });
  });

  test('aggregerar PVK1–3 i Infarter och hanterar tom data utan NaN', () => {
    const empty = buildDashboard([], 'sjukhus', 'infart');
    expect(empty.saved).toBe(0);
    expect(empty.kpis.every(k => k.procent === null)).toBe(true);

    const p = makePatient('i1', 1, ['infart'], {
      I1: c('ja'), I4: m('ja'), I5: c('ja'), I6: c('2'),
      'PVK1.P3': c('ja'), 'PVK1.P5': c('ja'),
      'PVK2.P3': c('nej'), 'PVK2.P5': c('nej'), 'PVK2.P6': m('fixering', 'etikett'),
    });
    const dash = buildDashboard([p], 'enhet', 'infart');
    expect(dash.kpis.find(k => k.id === 'i4')).toMatchObject({ antal: 1, bas: 1, procent: 100 });
    expect(dash.kpis.find(k => k.id === 'p5')).toMatchObject({ antal: 1, bas: 2, procent: 50 });
    expect(dash.kpis.find(k => k.id === 'p3')).toMatchObject({ antal: 1, bas: 2, procent: 50 });
    expect(dash.topItems).toHaveLength(2);
  });

  test('fungerar på övningsdatan för alla tre områden', () => {
    const demo = createDemoData();
    for (const module of ['fall', 'mun', 'infart'] as const) {
      const dash = buildDashboard(demo.patienter, 'sjukhus', module);
      expect(dash.saved).toBeGreaterThan(0);
      expect(dash.comparisonBars.length).toBeGreaterThan(0);
    }
  });
});
