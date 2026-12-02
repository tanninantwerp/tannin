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
  it('uses the colour when a wine has no section', () => {
    expect(wineSectionOf(w('a', { colour: 'white' }))).toBe('white');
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
        w('r2', { position: 2 }),
        w('r1', { position: 1 }),
        w('l1', { sectionId: 'light-reds' }),
        w('s1', { colour: 'sparkling' }),
        w('lb', { colour: 'sparkling', lastBottle: true }),
      ],
      sections,
    );
    expect(groups.map((g) => [g.section.id, g.wines.map((x) => x.id)])).toEqual([
      ['sparkling', ['s1']],
      ['light-reds', ['l1']],
      ['red', ['r1', 'r2']],
      ['last-bottles', ['lb']],
    ]);
  });
});
