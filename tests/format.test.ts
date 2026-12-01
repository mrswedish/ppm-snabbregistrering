import { expect, test } from 'vitest';
import { QUESTIONS } from '../src/domain/catalog';
import { answerText, formatPeriod, formatPeriodRange, mergeMessage, skipQuestion } from '../src/components/format';

test('svaren visas med katalogens text', () => {
  expect(answerText(QUESTIONS.F1, { kind: 'choice', value: 'ja' })).toBe('Ja');
  expect(answerText(QUESTIONS.F6, { kind: 'multi', values: [] })).toBe('Inga');
  expect(answerText(QUESTIONS.F6, { kind: 'multi', values: ['sockor', 'tillsyn'] }))
    .toBe('Antihalksockor/skor; Extra tillsyn');
  expect(answerText(QUESTIONS.M5, { kind: 'multi', values: ['annat'], other: 'Tandtråd' }))
    .toBe('Annat: Tandtråd');
  expect(answerText(QUESTIONS.F9, { kind: 'text', text: '  ' })).toBe('Ingen kommentar');
  expect(answerText(QUESTIONS.F9, { kind: 'text', text: 'Bra' })).toBe('Bra');
  expect(answerText(QUESTIONS.F1, { kind: 'skipped' })).toBe('Ej besvarad');
  expect(answerText(QUESTIONS.F1, undefined)).toBe('Ej besvarad');
  expect(answerText(QUESTIONS.F9, { kind: 'skipped' })).toBe('Ingen kommentar');
  expect(answerText(QUESTIONS.F9, undefined)).toBe('Ingen kommentar');
});

test('sammanslagningens meddelande anger nya nummer', () => {
  expect(mergeMessage({ added: 2, updated: 1, renumbered: [] }))
    .toBe('Sammanslagningen är klar. Tillagda: 2. Uppdaterade: 1. Ingen inläst patient fick nytt nummer.');
  expect(mergeMessage({ added: 1, updated: 0, renumbered: [{ id: 'b', from: 1, to: 2 }] }))
    .toBe('Sammanslagningen är klar. Tillagda: 1. Uppdaterade: 0. 1 inläst patient fick nytt nummer, '
      + 'eftersom numret redan fanns: 1 → 2.');
  expect(mergeMessage({
    added: 2, updated: 0, renumbered: [{ id: 'b', from: 1, to: 3 }, { id: 'c', from: 2, to: 4 }],
  })).toContain('2 inlästa patienter fick nytt nummer, eftersom numret redan fanns: 1 → 3, 2 → 4.');
});

test('frågan om att hoppa över säger vad som tas bort', () => {
  expect(skipQuestion({ replaces: true, lost: 0, typed: false })).toBe('Det sparade svaret tas bort.');
  expect(skipQuestion({ replaces: true, lost: 1, typed: false }))
    .toBe('Det sparade svaret tas bort, och även svaret på 1 följdfråga.');
  expect(skipQuestion({ replaces: true, lost: 5, typed: true }))
    .toBe('Det sparade svaret tas bort, och även svaren på 5 följdfrågor. Det du har skrivit sparas inte.');
  expect(skipQuestion({ replaces: false, lost: 0, typed: true })).toBe('Det du har skrivit sparas inte.');
});

test('formaterar mätmånad och intervall', () => {
  expect(formatPeriod('2026-11')).toBe('november 2026');
  expect(formatPeriod('2026-11-26')).toBe('2026-11-26');
  expect(formatPeriodRange('2026-09 – 2026-11')).toBe('september 2026 – november 2026');
});
