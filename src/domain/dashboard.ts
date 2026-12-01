// Nyckeltal och stapeldata för statistik-dashboarden i Sammanställning.
// Räknar precis som report.ts bara sparade patienter med valt område.
import { getCatalog } from './catalog';
import { isAnswered, visibleSteps } from './flow';
import { comments } from './report';
import type { ModuleId, Patient, PvkNo, StepKey } from './types';

export type MetricTone = 'positive' | 'warning' | 'neutral';

export interface KpiMetric {
  id: string;
  label: string;
  antal: number;
  bas: number;
  procent: number | null;
  tone: MetricTone;
}

export interface BarItem {
  label: string;
  antal: number;
  bas: number;
  procent: number | null;
}

export interface DashboardData {
  saved: number;
  drafts: number;
  commentCount: number;
  kpis: KpiMetric[];
  comparisonTitle: string;
  comparisonBars: BarItem[];
  topTitle: string;
  topItems: BarItem[];
}

const percent = (antal: number, bas: number): number | null =>
  bas === 0 ? null : Math.round((antal * 1000) / bas) / 10;

function choiceMetric(
  patienter: Patient[],
  key: StepKey,
  matchValue: string,
  id: string,
  label: string,
  tone: MetricTone,
): KpiMetric {
  let bas = 0;
  let antal = 0;
  for (const p of patienter) {
    const shown = visibleSteps(p.moduler, p.svar).some(s => s.key === key);
    if (!shown) continue;
    const ans = p.svar[key];
    if (ans?.kind === 'choice') {
      bas++;
      if (ans.value === matchValue) antal++;
    }
  }
  return { id, label, antal, bas, procent: percent(antal, bas), tone };
}

function multiIncludesMetric(
  patienter: Patient[],
  key: StepKey,
  matchValue: string,
  id: string,
  label: string,
  tone: MetricTone,
): KpiMetric {
  let bas = 0;
  let antal = 0;
  for (const p of patienter) {
    const shown = visibleSteps(p.moduler, p.svar).some(s => s.key === key);
    if (!shown) continue;
    const ans = p.svar[key];
    if (ans?.kind === 'multi') {
      bas++;
      if (ans.values.includes(matchValue)) antal++;
    }
  }
  return { id, label, antal, bas, procent: percent(antal, bas), tone };
}

function pvkChoiceMetric(
  patienter: Patient[],
  pvkQuestion: 'P3' | 'P5',
  matchValue: string,
  id: string,
  label: string,
  tone: MetricTone,
): KpiMetric {
  let bas = 0;
  let antal = 0;
  for (const p of patienter) {
    const shownKeys = new Set(visibleSteps(p.moduler, p.svar).map(s => s.key));
    for (const n of [1, 2, 3] as PvkNo[]) {
      const key = `PVK${n}.${pvkQuestion}` as StepKey;
      if (!shownKeys.has(key)) continue;
      const ans = p.svar[key];
      if (ans?.kind === 'choice') {
        bas++;
        if (ans.value === matchValue) antal++;
      }
    }
  }
  return { id, label, antal, bas, procent: percent(antal, bas), tone };
}

function groupPatients(patienter: Patient[], groupBy: 'enhet' | 'sjukhus') {
  const groups = new Map<string, { namn: string; sjukhus: string; patienter: Patient[] }>();
  for (const p of patienter) {
    const namn = p[groupBy];
    const id = JSON.stringify([p.sjukhus, namn]);
    const g = groups.get(id) ?? { namn, sjukhus: p.sjukhus, patienter: [] };
    g.patienter.push(p);
    groups.set(id, g);
  }
  const all = [...groups.values()];
  return all
    .map(g => ({
      label: groupBy === 'enhet' && all.filter(o => o.namn === g.namn).length > 1
        ? `${g.namn} (${g.sjukhus})`
        : g.namn,
      patienter: g.patienter,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'sv'));
}

function multiTopItems(patienter: Patient[], keys: StepKey[], questionId: string): BarItem[] {
  const question = getCatalog().questions[questionId];
  if (!question) return [];
  let bas = 0;
  const counts = new Map<string, number>(question.options.map(o => [o.id, 0]));

  for (const p of patienter) {
    const shownKeys = new Set(visibleSteps(p.moduler, p.svar).map(s => s.key));
    for (const key of keys) {
      if (!shownKeys.has(key)) continue;
      const ans = p.svar[key];
      if (ans?.kind === 'multi' && isAnswered(ans)) {
        bas++;
        for (const v of ans.values) {
          if (counts.has(v)) counts.set(v, (counts.get(v) ?? 0) + 1);
        }
      }
    }
  }

  return question.options
    .map(o => {
      const antal = counts.get(o.id) ?? 0;
      return { label: o.label, antal, bas, procent: percent(antal, bas) };
    })
    .filter(item => item.antal > 0)
    .sort((a, b) => b.antal - a.antal || a.label.localeCompare(b.label, 'sv'));
}

export function buildDashboard(
  patienter: Patient[],
  groupBy: 'enhet' | 'sjukhus',
  module: ModuleId,
): DashboardData {
  const saved = patienter.filter(p => p.status === 'sparad' && p.moduler.includes(module));
  const drafts = patienter.filter(p => p.status === 'utkast' && p.moduler.includes(module)).length;
  const commentCount = comments(patienter, module).reduce((sum, u) => sum + u.poster.length, 0);
  const groups = groupPatients(saved, groupBy);

  if (module === 'fall') {
    const kpis: KpiMetric[] = [
      choiceMetric(saved, 'F1', 'ja', 'f1', 'Riskbedömning gjord', 'positive'),
      choiceMetric(saved, 'F3', 'ja', 'f3', 'Vårdplan vid risk', 'positive'),
      choiceMetric(saved, 'F7', 'ja', 'f7', 'Stämmer med vårdplan', 'positive'),
      choiceMetric(saved, 'F5', 'ja_avd', 'f5', 'Fallit på aktuell avd', 'warning'),
    ];
    const comparisonBars = groups.map(g => {
      const m = choiceMetric(g.patienter, 'F1', 'ja', 'f1', '', 'positive');
      return { label: g.label, antal: m.antal, bas: m.bas, procent: m.procent };
    });
    return {
      saved: saved.length,
      drafts,
      commentCount,
      kpis,
      comparisonTitle: `Riskbedömning gjord per ${groupBy === 'enhet' ? 'enhet' : 'sjukhus'}`,
      comparisonBars,
      topTitle: 'Vanligaste genomförda fallåtgärderna hos patienten',
      topItems: multiTopItems(saved, ['F6'], 'F6'),
    };
  }

  if (module === 'mun') {
    const kpis: KpiMetric[] = [
      choiceMetric(saved, 'M1', 'ja', 'm1', 'Riskbedömning gjord', 'positive'),
      choiceMetric(saved, 'M3', 'ja', 'm3', 'Vårdplan vid risk', 'positive'),
      choiceMetric(saved, 'M7', 'ja', 'm7', 'Mun utan anmärkning', 'positive'),
      choiceMetric(saved, 'M8', 'ja', 'm8', 'Fått borsta tänderna', 'positive'),
    ];
    const comparisonBars = groups.map(g => {
      const m = choiceMetric(g.patienter, 'M1', 'ja', 'm1', '', 'positive');
      return { label: g.label, antal: m.antal, bas: m.bas, procent: m.procent };
    });
    return {
      saved: saved.length,
      drafts,
      commentCount,
      kpis,
      comparisonTitle: `Riskbedömning gjord per ${groupBy === 'enhet' ? 'enhet' : 'sjukhus'}`,
      comparisonBars,
      topTitle: 'Vanligaste genomförda munvårdsåtgärderna hos patienten',
      topItems: multiTopItems(saved, ['M5'], 'M5'),
    };
  }

  if (module === 'infart') {
    const kpis: KpiMetric[] = [
      choiceMetric(saved, 'I1', 'ja', 'i1', 'Har CVK / CDK / SVP', 'neutral'),
      multiIncludesMetric(saved, 'I4', 'ja', 'i4', 'Central infart u.a.', 'positive'),
      choiceMetric(saved, 'I5', 'ja', 'i5', 'Har PVK', 'neutral'),
      pvkChoiceMetric(saved, 'P5', 'ja', 'p5', 'PVK utan anmärkning', 'positive'),
      pvkChoiceMetric(saved, 'P3', 'ja', 'p3', 'PVK suttit > 72 h', 'warning'),
    ];
    const comparisonBars = groups.map(g => {
      const m = pvkChoiceMetric(g.patienter, 'P5', 'ja', 'p5', '', 'positive');
      return { label: g.label, antal: m.antal, bas: m.bas, procent: m.procent };
    });
    return {
      saved: saved.length,
      drafts,
      commentCount,
      kpis,
      comparisonTitle: `PVK utan anmärkning per ${groupBy === 'enhet' ? 'enhet' : 'sjukhus'}`,
      comparisonBars,
      topTitle: 'Vanligaste PVK-anmärkningarna vid inspektion',
      topItems: multiTopItems(saved, ['PVK1.P6', 'PVK2.P6', 'PVK3.P6'], 'P6'),
    };
  }

  // Dynamisk dashboard för egenkonfigurerade mätområden.
  const catalog = getCatalog();
  const ids = catalog.moduleQuestionIds[module] ?? [];
  const questions = ids.map(id => catalog.questions[id]).filter(q => q && !q.archived);
  const singleQs = questions.filter(q => q.type === 'single' && q.options.length > 0);
  const multiQ = questions.find(q => q.type === 'multi');

  const kpis: KpiMetric[] = singleQs.slice(0, 4).map(q => {
    const target = q.options.find(o => o.id === 'ja') ?? q.options[0];
    return choiceMetric(saved, q.id, target.id, q.id, `${q.label} (${target.label})`, 'positive');
  });

  const primary = singleQs[0];
  const primaryTarget = primary ? (primary.options.find(o => o.id === 'ja') ?? primary.options[0]) : undefined;
  const comparisonBars = primary && primaryTarget
    ? groups.map(g => {
        const m = choiceMetric(g.patienter, primary.id, primaryTarget.id, primary.id, '', 'positive');
        return { label: g.label, antal: m.antal, bas: m.bas, procent: m.procent };
      })
    : [];

  return {
    saved: saved.length,
    drafts,
    commentCount,
    kpis,
    comparisonTitle: primary && primaryTarget
      ? `${primary.label} (${primaryTarget.label}) per ${groupBy === 'enhet' ? 'enhet' : 'sjukhus'}`
      : `Översikt per ${groupBy === 'enhet' ? 'enhet' : 'sjukhus'}`,
    comparisonBars,
    topTitle: multiQ ? multiQ.label : 'Vanligaste flervalssvar',
    topItems: multiQ ? multiTopItems(saved, [multiQ.id], multiQ.id) : [],
  };
}
