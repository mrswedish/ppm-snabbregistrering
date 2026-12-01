// Ändringar av hela datamängden: export, import, övningsdata och rensning. Butiken kan köra en
// ändring igen på nyare data. Därför tar de destruktiva ändringarna bara bort de patienter som
// fanns när användaren bekräftade, och filer läses in en gång innan ändringen skapas.
import { isDemo } from './demo';
import { parseAppData } from './storage';
import type { Change } from './store';
import { mergeData, type Renumbered } from './transfer';
import type { AppData, Patient } from './types';

/** Samma objekt när inget går att göra eller resultatet inte skulle gå att läsa in igen. */
function safely(change: Change): Change {
  return current => {
    try {
      const next = change(current);
      if (next === current) return current;
      return parseAppData(JSON.parse(JSON.stringify(next))).ok ? next : current;
    } catch {
      return current;
    }
  };
}

// Nummer och tidpunkter kan bli andra när en köad ändring körs om, så de jämförs inte.
const content = (p: Patient) =>
  JSON.stringify([p.sjukhus, p.enhet, p.datum, p.moduler, p.status, p.svar]);

/**
 * Efter en JSON-export av `exported`. Räknaren blir som mest antalet patienter som inte kom med
 * i filen med samma innehåll, och den höjs aldrig.
 */
export function exportedChange(exported: AppData, at: string): Change {
  const inFile = new Map(exported.patienter.map(p => [p.id, content(p)]));
  return safely(current => {
    const missing = current.patienter.filter(p => inFile.get(p.id) !== content(p)).length;
    const andringarSedanExport = Math.min(current.andringarSedanExport, missing);
    const senasteExport =
      current.senasteExport !== null && Date.parse(current.senasteExport) >= Date.parse(at)
        ? current.senasteExport
        : at;
    return andringarSedanExport === current.andringarSedanExport
      && senasteExport === current.senasteExport
      ? current
      : { ...current, andringarSedanExport, senasteExport };
  });
}

export interface MergeResult {
  added: number;
  updated: number;
  /** Inlästa patienter som fick nytt nummer, i filens ordning. */
  renumbered: Renumbered[];
}

/** result() är null om ändringen inte kunde göras. */
export function mergeChange(
  incoming: AppData,
): { change: Change; result(): MergeResult | null } {
  let result: MergeResult | null = null;
  const change: Change = current => {
    let counts: MergeResult = { added: 0, updated: 0, renumbered: [] };
    const next = safely(data => {
      const merged = mergeData(data, incoming);
      counts = { added: merged.added, updated: merged.updated, renumbered: merged.renumbered };
      return counts.added + counts.updated === 0 ? data : merged.data;
    })(current);
    // Något var nytt men datan blev orörd: sammanslagningen avvisades.
    result = next === current && counts.added + counts.updated > 0 ? null : counts;
    return next;
  };
  return { change, result: () => result };
}

/**
 * Byter ut patienterna i `confirmed` mot filens. Patienter som har tillkommit efter
 * bekräftelsen behålls, liksom de lokala inställningarna. Filens inställningar används bara
 * när det inte finns några lokala.
 */
export function replaceChange(incoming: AppData, confirmed: string[]): Change {
  const replaced = new Set([...confirmed, ...incoming.patienter.map(p => p.id)]);
  return safely(current => {
    const kept = current.patienter.filter(p => !replaced.has(p.id));
    const settings = current.settings ?? incoming.settings;
    if (kept.length === current.patienter.length && incoming.patienter.length === 0
      && settings === current.settings) {
      return current;
    }
    const base: AppData = {
      ...current,
      settings,
      patienter: kept,
      // Gamla nummer delas inte ut igen.
      nastaNummer: Math.max(
        current.nastaNummer, incoming.nastaNummer, ...kept.map(p => p.nummer + 1),
      ),
    };
    // Bara de behållna patienterna saknas i en fil.
    return { ...mergeData(base, incoming).data, andringarSedanExport: kept.length };
  });
}

/**
 * Tar bort patienterna i `confirmed`. Allt annat behålls, även nästa patientnummer så att
 * gamla nummer inte delas ut igen.
 */
export function clearChange(confirmed: string[]): Change {
  const removed = new Set(confirmed);
  return safely(current => {
    const kept = current.patienter.filter(p => !removed.has(p.id));
    if (kept.length === current.patienter.length) return current;
    return {
      ...current,
      patienter: kept,
      andringarSedanExport: Math.min(current.andringarSedanExport, kept.length),
    };
  });
}

/** Som clearChange, men kan aldrig ta bort en riktig patient. */
export function removeDemoChange(confirmed: string[]): Change {
  return clearChange(confirmed.filter(id => isDemo({ id })));
}
