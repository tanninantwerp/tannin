/**
 * Finding a wine on the list from what a label photo says (Sacha, 2026-12-08):
 * for bottles with no barcode, in Scan bottles and Taste. The label is read by
 * the same Workers AI as "Scan the label" (lib/labelScan.ts); this file only
 * compares what it read with the list, so it can be tested without the model.
 */

export interface LabelRead {
  producer?: string;
  name?: string;
  vintage?: string | number | null;
}

export interface Matchable {
  producer: string;
  name: string;
  vintage?: number | string | null;
}

/** Words that say nothing about which wine it is. */
const NOISE = new Set([
  'domaine', 'dom', 'chateau', 'clos', 'cave', 'caves', 'cantina', 'bodega', 'bodegas', 'weingut', 'tenuta', 'azienda', 'agricola',
  'quinta', 'maison', 'vignoble', 'vignobles', 'wine', 'wines', 'vin', 'vino', 'vinho', 'wein', 'les', 'des', 'del', 'della', 'dei',
  'the', 'and', 'et', 'und', 'von', 'van', 'cuvee', 'rouge', 'blanc', 'tinto', 'blanco', 'rosso', 'bianco', 'red', 'white',
  'appellation', 'controlee', 'protegee', 'aop', 'aoc', 'doc', 'docg', 'igp', 'igt', 'vdf', 'france',
]);

export function words(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !NOISE.has(w) && !/^(19|20)\d\d$/.test(w));
}

/** 0 to 1: how much of what the label says is in this wine's producer and name, plus a little for the same year. */
export function labelScore(read: LabelRead, wine: Matchable): number {
  const want = [...new Set(words(`${read.producer ?? ''} ${read.name ?? ''}`))];
  if (want.length === 0) return 0;
  const have = new Set(words(`${wine.producer} ${wine.name}`));
  const hits = want.filter((w) => have.has(w) || [...have].some((h) => h.length >= 5 && w.length >= 5 && (h.startsWith(w) || w.startsWith(h)))).length;
  let score = hits / want.length;
  // The producer alone is worth something: it narrows the list a lot.
  const producerWords = words(read.producer ?? '');
  if (producerWords.length && producerWords.every((w) => have.has(w))) score = Math.max(score, 0.4);
  const year = String(read.vintage ?? '').trim();
  if (score > 0 && year && String(wine.vintage ?? '') === year) score += 0.1;
  return Math.min(1, score);
}

/** The wines the label could be, best first, at most `limit`. `sure` when one clearly wins. */
export function matchLabel<T extends Matchable>(read: LabelRead, list: readonly T[], limit = 6): { hits: T[]; sure: boolean } {
  const scored = list
    .map((wine) => ({ wine, score: labelScore(read, wine) }))
    .filter((x) => x.score >= 0.34)
    .sort((a, b) => b.score - a.score);
  const [first, second] = scored;
  const sure = !!first && first.score >= 0.6 && (!second || first.score - second.score >= 0.25);
  return { hits: scored.slice(0, limit).map((x) => x.wine), sure };
}
