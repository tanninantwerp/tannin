import { describe, expect, it } from 'vitest';
import { glassKey } from './glassName';

const same = (a: string, b: string) => expect(glassKey(a)).toBe(glassKey(b));

describe('glassKey', () => {
  it('ignores the year in front, NV and a year at the end', () => {
    same('2021 Antinori - Tignanello', 'Antinori - Tignanello');
    same('NV Champagne Monmarthe - Les Grimpants', 'Champagne Monmarthe - Les Grimpants');
    same('El Escocés Volante - En Sus Trece 2013', 'El Escocés Volante - En Sus Trece');
  });
  it('reads Dom. as Domaine', () => {
    same('Dom. Dhomme - Clos des Fresnaies', 'Domaine Dhomme - Clos des Fresnaies');
    same('2023 Dom. Thomas Collardot - Bourgogne Aligoté', 'Domaine Thomas Collardot - Bourgogne Aligote');
  });
  it('ignores dashes, curly quotes, accents, case and spacing', () => {
    same('El Escocés Volante – El Puño Old Vine Garnacha', 'El Escocés Volante - El Puño Old Vine Garnacha');
    same('Belles du Sud - L’Îlot', "belles du sud  l'ilot");
  });
  it('keeps different wines apart', () => {
    expect(glassKey('Idiom - Viognier')).not.toBe(glassKey('Idiom - Zinfandel'));
    expect(glassKey('Ta-nnin Label Brut')).not.toBe(glassKey('Ta-nnin Label - Champagne'));
    expect(glassKey('Domaine Saint-Cyr - French Kiss')).not.toBe(glassKey('Dom. Saint-Cyr - French Kiss Kanon'));
  });
  it('does not treat a word like dominio as Dom.', () => {
    expect(glassKey('Dominio del Aguila - Pícaro')).toBe('dominio del aguila picaro');
  });
});
