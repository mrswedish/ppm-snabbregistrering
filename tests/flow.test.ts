import { describe, expect, test } from 'vitest';
import { QUESTIONS } from '../src/domain/catalog';
import { isAnswered, nextStepKey, resumeStepKey, setAnswer, setModules, visibleSteps, unansweredSteps } from '../src/domain/flow';
import type { Answer, Answers, ModuleId, Patient } from '../src/domain/types';

const c = (value: string): Answer => ({ kind: 'choice', value });

const keys = (moduler: ModuleId[], svar: Answers) => visibleSteps(moduler, svar).map(s => s.key);

const patient = (svar: Answers, moduler: ModuleId[] = ['fall']): Patient => ({
  id: 'p1', nummer: 1, status: 'utkast',
  sjukhus: 'Sjukhus C', enhet: 'Kirurgisk vårdavdelning', datum: '2026-11-26', moduler,
  svar, skapad: '2026-01-01T00:00:00.000Z', andrad: '2026-01-01T00:00:00.000Z',
});

test('fall utan risk', () => {
  expect(keys(['fall'], { F1: c('ja'), F2: c('nej') }))
    .toEqual(['F1','F2','F5','F6','F7','F8','F9']);
});
test('fall med risk och plan visar F3 och F4', () => {
  expect(keys(['fall'], { F1: c('ja'), F2: c('ja'), F3: c('ja') }))
    .toEqual(['F1','F2','F3','F4','F5','F6','F7','F8','F9']);
});
test('mun följer samma kedja', () => {
  expect(keys(['mun'], { M1: c('nej') })).toEqual(['M1','M5','M6','M7','M8','M9']);
});
test('överhoppad förälder döljer följdfrågor', () => {
  expect(keys(['fall'], { F1: { kind: 'skipped' } })).not.toContain('F2');
});
test('infarter utan CVK och PVK', () => {
  expect(keys(['infart'], { I1: c('nej'), I5: c('nej') })).toEqual(['I1','I5','I7']);
});
test('två PVK ger två block, P6 bara för den med Nej', () => {
  const k = keys(['infart'], { I1: c('nej'), I5: c('ja'), I6: c('2'),
    'PVK1.P5': c('nej'), 'PVK2.P5': c('borttagen') });
  expect(k).toContain('PVK1.P6');
  expect(k).toContain('PVK2.P7');
  expect(k).not.toContain('PVK2.P6');
  expect(k).not.toContain('PVK3.P1');
});
test('överhoppad I6 ger inga PVK-block', () => {
  expect(keys(['infart'], { I5: c('ja'), I6: { kind: 'skipped' } })
    .some(k => k.startsWith('PVK'))).toBe(false);
});
test('ändrat F1 rensar hela kedjan', () => {
  const p = setAnswer(patient({ F1: c('ja'), F2: c('ja'), F3: c('ja'),
    F4: { kind: 'multi', values: ['sockor'] } }), 'F1', c('nej'));
  expect(Object.keys(p.svar)).toEqual(['F1']);
});
test('färre PVK rensar överskjutande block', () => {
  const p = setAnswer(patient({ I5: c('ja'), I6: c('3'), 'PVK3.P1': c('ja') }, ['infart']), 'I6', c('1'));
  expect(p.svar['PVK3.P1']).toBeUndefined();
});
test('avslaget område rensar dess svar, tomt val avvisas', () => {
  const p = patient({ F1: c('nej'), M1: c('nej') }, ['fall','mun']);
  expect(setModules(p, ['mun']).svar).toEqual({ M1: c('nej') });
  expect(() => setModules(p, [])).toThrow();
});
test('återuppta och nästa steg', () => {
  const p = patient({ F1: c('nej') });
  expect(resumeStepKey(p)).toBe('F5');
  expect(nextStepKey(p, 'F9')).toBeNull();
});

test('moduler kommer i fast ordning oavsett valordning', () => {
  expect(keys(['infart', 'mun', 'fall'], {})).toEqual([
    'F1','F5','F6','F7','F8','F9', 'M1','M5','M6','M7','M8','M9', 'I1','I5','I7']);
});
test('mun med risk och plan visar M2 till M4', () => {
  expect(keys(['mun'], { M1: c('ja'), M2: c('ja'), M3: c('ja') }))
    .toEqual(['M1','M2','M3','M4','M5','M6','M7','M8','M9']);
});
test('svar på dold förälder räknas inte', () => {
  expect(keys(['fall'], { F1: c('nej'), F2: c('ja'), F3: c('ja') }))
    .toEqual(['F1','F5','F6','F7','F8','F9']);
  expect(keys(['infart'], { I5: c('nej'), I6: c('2') })).toEqual(['I1','I5','I7']);
});
test('CVK ger I2 till I4', () => {
  expect(keys(['infart'], { I1: c('ja') })).toEqual(['I1','I2','I3','I4','I5','I7']);
});
test('stegordning med tre PVK, och stegen bär PVK-nummer', () => {
  const steps = visibleSteps(['infart'], { I5: c('ja'), I6: c('3') });
  const block = (n: number) => ['P1','P2','P3','P4','P5','P7'].map(p => `PVK${n}.${p}`);
  expect(steps.map(s => s.key)).toEqual(['I1','I5','I6', ...block(1), ...block(2), ...block(3), 'I7']);
  expect(steps.find(s => s.key === 'PVK2.P1')).toEqual({ key: 'PVK2.P1', question: QUESTIONS.P1, pvk: 2 });
  expect(steps[0].pvk).toBeUndefined();
});
test('setAnswer sätter andrad utan att ändra originalet', () => {
  const before = patient({ F1: c('ja'), F2: c('nej') });
  const after = setAnswer(before, 'F1', c('nej'));
  expect(after.andrad).not.toBe(before.andrad);
  expect(before.svar).toEqual({ F1: c('ja'), F2: c('nej') });
});
test('överhoppad fråga räknas som besökt vid återupptagning', () => {
  expect(resumeStepKey(patient({ F1: { kind: 'skipped' } }))).toBe('F5');
});
test('nästa steg följer synliga frågor, null när allt har en post', () => {
  const p = patient({ F1: c('nej') });
  expect(nextStepKey(p, 'F1')).toBe('F5');
  const klar = patient(Object.fromEntries(
    ['F1','F5','F6','F7','F8','F9'].map(k => [k, { kind: 'skipped' }])));
  expect(resumeStepKey(klar)).toBeNull();
});
test('isAnswered', () => {
  expect(isAnswered(undefined)).toBe(false);
  expect(isAnswered({ kind: 'skipped' })).toBe(false);
  expect(isAnswered({ kind: 'text', text: '  ' })).toBe(false);
  expect(isAnswered({ kind: 'text', text: 'x' })).toBe(true);
  expect(isAnswered(c('nej'))).toBe(true);
  expect(isAnswered({ kind: 'multi', values: [] })).toBe(true);
});

describe('frågekatalog', () => {
  const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);
  const labels = (id: keyof typeof QUESTIONS) => QUESTIONS[id].options.map(o => o.label);
  const A_MUN = [
    'Hjälp med munvård/assistans/guidning vid munvård',
    'Skötsel av protes/proteser',
    'Fukta/skölja munnen eller ge vatten',
    'Munvård var fjärde timma eller vid behov',
    'Smörja läppar',
  ];

  test('alla 32 id finns och stämmer med sin nyckel', () => {
    const expected = [...ids('F', 9), ...ids('M', 9), ...ids('I', 7), ...ids('P', 7)];
    expect(expected).toHaveLength(32);
    expect(Object.keys(QUESTIONS).sort()).toEqual([...expected].sort());
    for (const [key, q] of Object.entries(QUESTIONS)) expect(q.id).toBe(key);
  });
  test('frågetexter är specens', () => {
    expect(QUESTIONS.F4.label).toBe('Vilka åtgärder är insatta enligt journalen?');
    expect(QUESTIONS.M5.label).toBe('Vid besök hos patienten, vilka åtgärder är genomförda?');
    expect(QUESTIONS.I1.label).toBe('Har patienten CVK eller CDK eller subkutan venport med nål i?');
    expect(QUESTIONS.P6.label).toBe('Anmärkningar utvändigt vid klinisk inspektion');
  });
  test('Å-mun är specens text, M5 har även Annat med fritext', () => {
    expect(labels('M4')).toEqual(A_MUN);
    expect(labels('M5')).toEqual([...A_MUN, 'Annat']);
    expect(QUESTIONS.M5.options.at(-1)).toEqual({ id: 'annat', label: 'Annat', hasText: true });
  });
  test('svarskoder', () => {
    const codes = (id: keyof typeof QUESTIONS) => QUESTIONS[id].options.map(o => o.id);
    const aFall = ['sockor','bottenlage','ganghjalp','rorelselarm','tillsyn','extravak'];
    const aMun = ['munvard_hjalp','proteser','fukta','var_fjarde','lappar'];
    expect(codes('F1')).toEqual(['ja','nej']);
    expect(codes('F4')).toEqual(aFall);
    expect(codes('F6')).toEqual(aFall);
    expect(codes('F5')).toEqual(['ja_avd','ja_annan','nej']);
    expect(codes('F7')).toEqual(['ja','nej','ej_aktuellt']);
    expect(codes('M6')).toEqual(['ja','nej','ej_aktuellt']);
    expect(codes('F8')).toEqual(['ja','nej','kan_inte','ej_aktuellt']);
    expect(codes('M8')).toEqual(['ja','nej','kan_inte','ej_aktuellt']);
    expect(codes('M4')).toEqual(aMun);
    expect(codes('M5')).toEqual([...aMun, 'annat']);
    expect(codes('I4')).toEqual(['ja','fixering','blod_vatska','infektion','etikett','datum']);
    expect(codes('I6')).toEqual(['1','2','3']);
    expect(codes('P5')).toEqual(['ja','nej','borttagen']);
    expect(codes('P6')).toEqual(['fixering','blod_vatska','infektion','etikett','markning','yttre_forband']);
  });
  test('Inga och uteslutande val', () => {
    const all = Object.values(QUESTIONS);
    expect(all.filter(q => q.allowNone).map(q => q.id).sort()).toEqual(['F4','F6','M4','M5','P6']);
    expect(all.flatMap(q => q.options.filter(o => o.exclusive).map(o => `${q.id}.${o.id}`)))
      .toEqual(['I4.ja']);
  });
});

describe('unansweredSteps', () => {
  const keys = (p: Parameters<typeof unansweredSteps>[0]) => unansweredSteps(p).map(s => s.key);
  const base = {
    id: 'a', nummer: 1, status: 'utkast' as const, sjukhus: 'Sjukhus C',
    enhet: 'Kirurgisk vårdavdelning', datum: '2026-11-26',
    skapad: '2026-11-26T08:00:00.000Z', andrad: '2026-11-26T08:00:00.000Z',
  };

  test('fritextfrågor räknas inte', () => {
    expect(keys({ ...base, moduler: ['fall'], svar: {} })).toEqual(['F1', 'F5', 'F6', 'F7', 'F8']);
  });

  test('fritext i PVK-blocket räknas inte', () => {
    const svar = {
      I1: { kind: 'choice' as const, value: 'nej' },
      I5: { kind: 'choice' as const, value: 'ja' },
      I6: { kind: 'choice' as const, value: '1' },
    };
    expect(keys({ ...base, moduler: ['infart'], svar }))
      .toEqual(['PVK1.P1', 'PVK1.P2', 'PVK1.P3', 'PVK1.P5']);
  });

  test('överhoppad räknas som obesvarad, Inga som besvarad', () => {
    const svar = {
      F1: { kind: 'skipped' as const },
      F5: { kind: 'choice' as const, value: 'nej' },
      F6: { kind: 'multi' as const, values: [] },
    };
    expect(keys({ ...base, moduler: ['fall'], svar })).toEqual(['F1', 'F7', 'F8']);
  });
});
