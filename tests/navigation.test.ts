import { expect, test } from 'vitest';
import { answerEdit } from '../src/domain/edits';
import { visibleSteps } from '../src/domain/flow';
import { stepAfterAnswer } from '../src/domain/navigation';
import type { Answer, ModuleId, Patient, StepKey } from '../src/domain/types';

const c = (value: string): Answer => ({ kind: 'choice', value });
const T = '2026-11-26T09:00:00.000Z';

const patient = (moduler: ModuleId[], svar: Patient['svar']): Patient => ({
  id: 'p1', nummer: 1, status: 'utkast',
  sjukhus: 'Sjukhus C', enhet: 'Kirurgisk vårdavdelning', datum: '2026-11-26', moduler,
  svar, skapad: '2026-01-01T00:00:00.000Z', andrad: '2026-01-01T00:00:00.000Z',
});

/** Öppnar `start` från granskningen och svarar enligt `answer` tills flödet går tillbaka. */
function fromReview(p: Patient, start: StepKey, answer: (key: StepKey) => Answer): StepKey[] {
  const reviewKeys = new Set(visibleSteps(p.moduler, p.svar).map(s => s.key));
  const asked: StepKey[] = [];
  let key: StepKey | null = start;
  while (key) {
    asked.push(key);
    p = answerEdit(key, answer(key), T)(p);
    key = stepAfterAnswer(p, key, reviewKeys);
    if (asked.length > 50) throw new Error('loop');
  }
  return asked;
}

test('utan granskning går flödet till nästa steg, och till granskningen efter sista', () => {
  const p = patient(['fall'], { F1: c('nej') });
  expect(stepAfterAnswer(p, 'F1', null)).toBe('F5');
  expect(stepAfterAnswer(p, 'F9', null)).toBeNull();
});

test('F2 Nej till Ja frågar F3 och F4 och går sedan tillbaka', () => {
  const p = patient(['fall'], { F1: c('ja'), F2: c('nej'), F5: c('nej') });
  const asked = fromReview(p, 'F2', key =>
    key === 'F4' ? { kind: 'multi', values: [] } : c('ja'));
  expect(asked).toEqual(['F2', 'F3', 'F4']);
});

test('I1 Nej till Ja frågar I2, I3 och I4', () => {
  const p = patient(['infart'], { I1: c('nej'), I5: c('nej') });
  const asked = fromReview(p, 'I1', key =>
    key === 'I4' ? { kind: 'multi', values: ['ja'] } : c('ja'));
  expect(asked).toEqual(['I1', 'I2', 'I3', 'I4']);
});

test('I5 Ja och I6 = 2 frågar båda PVK-blocken', () => {
  const p = patient(['infart'], { I1: c('nej'), I5: c('nej') });
  const asked = fromReview(p, 'I5', key => {
    if (key === 'I5') return c('ja');
    if (key === 'I6') return c('2');
    if (key.endsWith('P4') || key.endsWith('P7')) return { kind: 'text', text: '' };
    return c('ja');
  });
  const pvk = (n: number) => ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']
    .filter(id => id !== 'P6').map(id => `PVK${n}.${id}`);
  expect(asked).toEqual(['I5', 'I6', ...pvk(1), ...pvk(2)]);
});

test('överhoppad fråga från granskningen går tillbaka när inget nytt visas', () => {
  const p = patient(['fall'], { F1: c('nej') });
  const reviewKeys = new Set(visibleSteps(p.moduler, p.svar).map(s => s.key));
  const after = answerEdit('F5', { kind: 'skipped' }, T)(p);
  expect(stepAfterAnswer(after, 'F5', reviewKeys)).toBeNull();
});

const pvkBlock = (n: number, p5 = 'ja') => ({
  [`PVK${n}.P1`]: c('ja'), [`PVK${n}.P2`]: c('ja'), [`PVK${n}.P3`]: c('nej'),
  [`PVK${n}.P4`]: { kind: 'text', text: '' }, [`PVK${n}.P5`]: c(p5),
  [`PVK${n}.P7`]: { kind: 'text', text: '' },
}) as Patient['svar'];

const newBlock = (n: number) => ['P1', 'P2', 'P3', 'P4', 'P5', 'P7'].map(id => `PVK${n}.${id}`);
const answerAll = (key: StepKey): Answer => {
  if (key === 'I6') throw new Error('I6 sätts av testet');
  return key.endsWith('P4') || key.endsWith('P7') ? { kind: 'text', text: '' } : c('ja');
};

test('I6 1 till 2 från granskningen frågar hela PVK2 och hoppar över PVK1', () => {
  const p = patient(['infart'], { I1: c('nej'), I5: c('ja'), I6: c('1'), ...pvkBlock(1) });
  const asked = fromReview(p, 'I6', key => (key === 'I6' ? c('2') : answerAll(key)));
  expect(asked).toEqual(['I6', ...newBlock(2)]);
});

test('I6 2 till 3 från granskningen frågar hela PVK3 och hoppar över PVK1 och PVK2', () => {
  const p = patient(['infart'], {
    I1: c('nej'), I5: c('ja'), I6: c('2'), ...pvkBlock(1), ...pvkBlock(2, 'nej'),
    'PVK2.P6': { kind: 'multi', values: [] },
  });
  const asked = fromReview(p, 'I6', key => (key === 'I6' ? c('3') : answerAll(key)));
  expect(asked).toEqual(['I6', ...newBlock(3)]);
});

test('I6 1 till 3 frågar PVK2 och PVK3', () => {
  const p = patient(['infart'], { I1: c('nej'), I5: c('ja'), I6: c('1'), ...pvkBlock(1) });
  const asked = fromReview(p, 'I6', key => (key === 'I6' ? c('3') : answerAll(key)));
  expect(asked).toEqual(['I6', ...newBlock(2), ...newBlock(3)]);
});
