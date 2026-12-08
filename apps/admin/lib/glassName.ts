/**
 * Compares a bar-list glass name with a bottle's 'Producer - Wine' name, so
 * '+ Add to bar list' can tell a bottle is already poured by the glass even when
 * the glass was typed in by hand: the year ('2021 ...', 'NV'), 'Dom.' for
 * 'Domaine', dashes, accents, curly quotes, case and spacing are ignored.
 * Only names that are equal after that count: a near miss never blocks an add.
 */
export function glassKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[‘’ʼ`]/g, "'")
    .replace(/\bdom\b\.?/g, 'domaine')
    .replace(/\b(19|20)\d{2}\b/g, ' ')
    .replace(/\bnv\b/g, ' ')
    .replace(/[^a-z0-9']+/g, ' ')
    .trim();
}
