import { describe, expect, test } from 'vitest';
import { ENHETER, MODULES, SJUKHUS } from '../src/domain/catalog';
import { countDemo, createDemoData, isDemo } from '../src/domain/demo';
import { normalizeAnswer } from '../src/domain/edits';
import { visibleSteps } from '../src/domain/flow';
import { addPatient, emptyData, parseAppData } from '../src/domain/storage';
import { mergeData } from '../src/domain/transfer';
import { validateNoPersonalData } from '../src/utils/gdpr';

const demo = createDemoData();
const saved = demo.patienter.filter(p => p.status === 'sparad');
const answers = demo.patienter.flatMap(p => Object.values(p.svar));

describe('createDemoData', () => {
  test('går att läsa in, även efter en omväg genom JSON', () => {
    expect(parseAppData(demo)).toMatchObject({ ok: true });
    expect(parseAppData(JSON.parse(JSON.stringify(demo)))).toMatchObject({ ok: true });
  });

  test('ger samma data varje gång, med nya objekt', () => {
    expect(createDemoData()).toEqual(demo);
    expect(createDemoData().patienter[0]).not.toBe(demo.patienter[0]);
  });

  test('har inga inställningar och inga ändringar att exportera', () => {
    expect(demo).toMatchObject({ settings: null, andringarSedanExport: 0, senasteExport: null });
  });

  test.each(MODULES.map(m => m.id))('området %s har sparade patienter på flera enheter', module => {
    const patienter = saved.filter(p => p.moduler.includes(module));
    expect(new Set(patienter.map(p => p.enhet)).size).toBeGreaterThan(1);
    expect(new Set(patienter.map(p => p.sjukhus)).size).toBeGreaterThan(1);
  });

  test('sjukhus och enheter finns i listorna', () => {
    const units = ENHETER.flatMap(g => g.namn);
    for (const p of demo.patienter) {
      expect(SJUKHUS).toContain(p.sjukhus);
      expect(units).toContain(p.enhet);
    }
  });

  test('alla svar hör till synliga steg och har den form de sparas i', () => {
    for (const patient of demo.patienter) {
      const steps = new Map(visibleSteps(patient.moduler, patient.svar).map(s => [s.key as string, s]));
      for (const [key, answer] of Object.entries(patient.svar)) {
        expect(steps.has(key)).toBe(true);
        expect(normalizeAnswer(steps.get(key)!.question, answer!)).toEqual(answer);
      }
    }
  });

  test('fritexterna klarar personuppgiftskontrollen', () => {
    const texts = answers.flatMap(a => {
      if (a?.kind === 'text') return [a.text];
      return a?.kind === 'multi' && a.other ? [a.other] : [];
    });
    expect(texts.length).toBeGreaterThan(5);
    for (const text of texts) expect(validateNoPersonalData(text)).toEqual({ valid: true });
  });

  test('visar PVK 3, Annat, överhoppade frågor och en påbörjad patient', () => {
    expect(demo.patienter.some(p => p.svar['PVK3.P1'])).toBe(true);
    expect(answers.some(a => a?.kind === 'multi' && a.other)).toBe(true);
    expect(answers.some(a => a?.kind === 'skipped')).toBe(true);
    expect(demo.patienter.some(p => p.status === 'utkast')).toBe(true);
  });
});

describe('isDemo', () => {
  const real = addPatient(emptyData(), demo.patienter[0]).data;

  test('alla övningspatienter känns igen, även utkastet', () => {
    expect(demo.patienter.every(isDemo)).toBe(true);
  });

  test('en nyregistrerad patient räknas inte, inte heller med övningspatientens uppgifter', () => {
    expect(isDemo(real.patienter[0])).toBe(false);
  });

  test('kännetecknet finns kvar efter sammanslagning med omnumrering', () => {
    const merged = mergeData(real, demo).data;
    expect(countDemo(merged.patienter)).toBe(demo.patienter.length);
    expect(merged.patienter).toHaveLength(demo.patienter.length + 1);
  });
});
