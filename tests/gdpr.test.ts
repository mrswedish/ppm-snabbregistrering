import { describe, expect, test } from 'vitest';
import { validateNoPersonalData } from '../src/utils/gdpr';

describe('validateNoPersonalData', () => {
  test.each([
    'PVK sattes 2026-11-26 08:30',
    'Suttit 72 h, datum 2026-11-23 14:00:00',
    'Inspektion 2026-11-26 kl 08:30 utan anmärkning',
    'Gånghjälpmedel stod utom räckhåll',
    '',
  ])('godtar klinisk text: %s', text => {
    expect(validateNoPersonalData(text).valid).toBe(true);
  });

  test.each([
    '19850101-1234',
    '850101-1234',
    '198501011234',
    '850101+1234',
    '19850161-1234', // samordningsnummer
    'Ring 070-123 45 67',
    '1985-01-01 1234',
    'PVK sattes 2026-11-26 08:30, ring 070-123 45 67',
  ])('stoppar person- eller telefonnummer: %s', text => {
    expect(validateNoPersonalData(text).valid).toBe(false);
  });
});
