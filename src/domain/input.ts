// Tangent- och klickregler för frågeflödet. Ett dubbeltryck eller en nedhållen tangent får inte
// besvara nästa fråga, därför tar ett nytt steg inte emot något under de första millisekunderna.
export const INPUT_LOCK_MS = 300;

export function acceptsInput(shownAt: number, now: number): boolean {
  return now - shownAt >= INPUT_LOCK_MS;
}

interface KeyLike {
  key: string;
  repeat: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/** Index för svaret som siffertangenten 1–9 väljer, eller null. */
export function keyToOptionIndex(e: KeyLike, count: number, inTextField: boolean): number | null {
  if (inTextField || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return null;
  if (!/^[1-9]$/.test(e.key)) return null;
  const index = Number(e.key) - 1;
  return index < count ? index : null;
}
