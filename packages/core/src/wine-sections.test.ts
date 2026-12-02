import { describe, expect, it } from 'vitest';
import { DEFAULT_WINE_SECTIONS, groupWinesBySection, wineSectionOf, type Wine } from './types';

const w = (id: string, extra: Partial<Wine> = {}): Wine => ({
  id,
  name: id,
  producer: 'P',
  colour: 'red',
  country: 'France',
  bottle: 40,
  ...extra,
});

describe('wine sections', () => {
  it('picks the section by colour and country when a wine has none', () => {
    expect(wineSectionOf(w('a', { colour: 'white' }))).toBe('french-white');
    expect(wineSectionOf(w('b', { colour: 'red', country: 'Chile' }))).toBe('new-world-red');
    expect(wineSectionOf(w('c', { colour: 'orange', country: 'Slovenia' }))).toBe('orange');
    expect(wineSectionOf(w('d', { colour: 'red', country: 'Lebanon' }))).toBe('red');
  });

  it('falls back to the colour section when the section is not in the list', () => {
    const groups = groupWinesBySection([w('a', { colour: 'white' })], DEFAULT_WINE_SECTIONS);
    expect(groups.map((g) => g.section.id)).toEqual(['white']);
  });

  it('puts last bottles under Last bottles, whatever their section', () => {
    expect(wineSectionOf(w('a', { sectionId: 'loire', lastBottle: true }))).toBe('last-bottles');
  });

  it('groups in section order, then position, and skips empty sections', () => {
    const sections = [
      { id: 'light-reds', title: 'Light reds', position: 45 },
      ...DEFAULT_WINE_SECTIONS,
    ];
    const groups = groupWinesBySection(
      [
        w('r2', { position: 2, sectionId: 'red' }),
        w('r1', { position: 1, sectionId: 'red' }),
        w('l1', { sectionId: 'light-reds' }),
        w('x1', { sectionId: 'nowhere' }),
        w('s1', { colour: 'sparkling' }),
        w('lb', { colour: 'sparkling', lastBottle: true }),
      ],
      sections,
    );
    expect(groups.map((g) => [g.section.id, g.wines.map((x) => x.id)])).toEqual([
      ['sparkling', ['s1']],
      ['light-reds', ['l1']],
      ['red', ['x1', 'r1', 'r2']],
      ['last-bottles', ['lb']],
    ]);
  });
});
