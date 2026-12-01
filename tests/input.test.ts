import { expect, test } from 'vitest';
import { INPUT_LOCK_MS, acceptsInput, keyToOptionIndex } from '../src/domain/input';

const key = (k: string, extra: Partial<Parameters<typeof keyToOptionIndex>[0]> = {}) => ({
  key: k, repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...extra,
});

test('spärren gäller i 300 ms', () => {
  expect(INPUT_LOCK_MS).toBe(300);
  expect(acceptsInput(1000, 1299)).toBe(false);
  expect(acceptsInput(1000, 1300)).toBe(true);
});

test('siffran väljer svaret med samma nummer', () => {
  expect(keyToOptionIndex(key('2'), 6, false)).toBe(1);
  expect(keyToOptionIndex(key('1'), 6, false)).toBe(0);
  expect(keyToOptionIndex(key('6'), 6, false)).toBe(5);
});

test('ogiltiga tangenter ger null', () => {
  expect(keyToOptionIndex(key('7'), 6, false)).toBeNull();
  expect(keyToOptionIndex(key('0'), 6, false)).toBeNull();
  expect(keyToOptionIndex(key('a'), 6, false)).toBeNull();
  expect(keyToOptionIndex(key('Enter'), 6, false)).toBeNull();
  expect(keyToOptionIndex(key('2', { repeat: true }), 6, false)).toBeNull();
  expect(keyToOptionIndex(key('2', { ctrlKey: true }), 6, false)).toBeNull();
  expect(keyToOptionIndex(key('2', { metaKey: true }), 6, false)).toBeNull();
  expect(keyToOptionIndex(key('2', { altKey: true }), 6, false)).toBeNull();
  expect(keyToOptionIndex(key('2'), 6, true)).toBeNull();
});
