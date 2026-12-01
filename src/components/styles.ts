// Gemensamma klasser. Alla knappar är minst 44 px höga (WCAG 2.5.5).
const BUTTON = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold';

export const PRIMARY_BUTTON = `${BUTTON} bg-teal-800 text-white hover:bg-teal-900`;
export const SECONDARY_BUTTON = `${BUTTON} border border-slate-500 bg-white text-slate-900 hover:bg-slate-100`;
export const DANGER_BUTTON = `${BUTTON} bg-rose-800 text-white hover:bg-rose-900`;
export const DANGER_OUTLINE_BUTTON = `${BUTTON} border border-rose-800 bg-white text-rose-900 hover:bg-rose-50`;
export const PAGE_HEADING = 'font-display text-2xl font-bold tracking-tight text-slate-950';
