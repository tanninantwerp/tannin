import { describe, expect, it } from 'vitest';
import { labelScore, matchLabel } from './labelMatch';

const LIST = [
  { id: 'a', producer: 'Domaine de la Tournelle', name: 'Fleur de Savagnin', vintage: '2022' },
  { id: 'b', producer: 'Domaine de la Tournelle', name: 'Uva Arbosiana', vintage: '2021' },
  { id: 'c', producer: 'Antinori', name: 'Tignanello', vintage: '2021' },
  { id: 'd', producer: 'Château Branas Grand Poujeaux', name: 'Moulis', vintage: '2016' },
];

describe('matchLabel', () => {
  it('is sure when the label names one wine on the list', () => {
    const r = matchLabel({ producer: 'Marchesi Antinori', name: 'Tignanello', vintage: '2021' }, LIST);
    expect(r.hits[0].id).toBe('c');
    expect(r.sure).toBe(true);
  });

  it('copes with accents and capitals', () => {
    const r = matchLabel({ producer: 'CHATEAU BRANAS', name: 'Grand Poujeaux' }, LIST);
    expect(r.hits[0].id).toBe('d');
    expect(r.sure).toBe(true);
  });

  it('offers both wines of one producer when the cuvée is unclear', () => {
    const r = matchLabel({ producer: 'Domaine de la Tournelle', name: '' }, LIST);
    expect(r.hits.map((w) => w.id).sort()).toEqual(['a', 'b']);
    expect(r.sure).toBe(false);
  });

  it('picks the cuvée when it is read', () => {
    const r = matchLabel({ producer: 'Domaine de la Tournelle', name: 'Fleur de Savagnin', vintage: '2022' }, LIST);
    expect(r.hits[0].id).toBe('a');
    expect(r.sure).toBe(true);
  });

  it('finds nothing for a wine that is not on the list', () => {
    expect(matchLabel({ producer: 'Weingut Keller', name: 'Kirchspiel' }, LIST).hits).toEqual([]);
    expect(labelScore({}, LIST[0])).toBe(0);
  });
});
