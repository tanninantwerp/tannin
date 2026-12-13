/**
 * A wine's year as staff type it: a year like 2021, or letters for wines
 * without one, like NV (non-vintage) for most champagne. Stored as text
 * (migration 0071) and shown on the list exactly as kept here.
 */

/** Longest year text kept; the database allows the same (0071). */
export const VINTAGE_MAX = 12;

const NON_VINTAGE = /^(n\.?\s*v\.?|non[\s-]*vintage|sans\s+ann[ée]e|zonder\s+jaartal)$/i;
const YEAR = /^(1[89]|20)\d{2}$/;
const LETTERS = /^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9 .'\/-]*$/;

/**
 * What to save for what was typed: a year, letters (NV, MV, "Solera"...),
 * `null` for an empty box, or `undefined` when it is neither (e.g. "21",
 * "2O21"), so the form can say so instead of saving it.
 * Short letter codes are capitalised ("nv" becomes "NV"); "non vintage",
 * "n.v." and the French and Dutch wording all become NV.
 */
export function cleanVintage(input: string | number | null | undefined): string | null | undefined {
  const s = String(input ?? '').trim().replace(/\s+/g, ' ');
  if (!s) return null;
  if (NON_VINTAGE.test(s)) return 'NV';
  if (s.length > VINTAGE_MAX) return undefined;
  if (YEAR.test(s)) return s;
  if (!LETTERS.test(s)) return undefined;
  return s.length <= 3 ? s.toUpperCase() : s;
}

/** The hint under a Year box that was not saved. */
export const VINTAGE_HINT = 'A year like 2021, or letters like NV';
