import { describe, expect, it } from 'vitest';
import { cleanVintage } from './vintage';

describe('cleanVintage', () => {
  it('keeps a year', () => {
    expect(cleanVintage('2021')).toBe('2021');
    expect(cleanVintage(' 1998 ')).toBe('1998');
    expect(cleanVintage(2019)).toBe('2019');
  });
  it('turns the ways of writing non-vintage into NV', () => {
    for (const s of ['NV', 'nv', 'N.V.', 'n.v', 'Non vintage', 'non-vintage', 'Sans année', 'zonder jaartal']) {
      expect(cleanVintage(s)).toBe('NV');
    }
  });
  it('capitalises short letter codes and keeps longer words as typed', () => {
    expect(cleanVintage('mv')).toBe('MV');
    expect(cleanVintage('Solera')).toBe('Solera');
  });
  it('treats an empty box as no year', () => {
    expect(cleanVintage('')).toBeNull();
    expect(cleanVintage('  ')).toBeNull();
    expect(cleanVintage(null)).toBeNull();
  });
  it('refuses what is neither a year nor letters', () => {
    expect(cleanVintage('21')).toBeUndefined();
    expect(cleanVintage('2O21')).toBeUndefined();
    expect(cleanVintage('3021')).toBeUndefined();
    expect(cleanVintage('this is far too long')).toBeUndefined();
  });
});
