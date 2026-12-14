import { describe, expect, it } from 'vitest';
import { dropIndex, dropVisible, moveVisible, orderOf, placeNear, renumber } from './wineOrder';

describe('orderOf', () => {
  it('sorts by position and keeps ties in the order given', () => {
    expect(orderOf([{ id: 'c', position: 6 }, { id: 'a', position: 2 }, { id: 'b', position: 6 }])).toEqual(['a', 'c', 'b']);
  });
});

describe('placeNear', () => {
  it('puts a wine just before or after another', () => {
    expect(placeNear(['a', 'b', 'c', 'd'], 'd', 'b', 'before')).toEqual(['a', 'd', 'b', 'c']);
    expect(placeNear(['a', 'b', 'c', 'd'], 'a', 'c', 'after')).toEqual(['b', 'c', 'a', 'd']);
  });
  it('leaves the order alone for unknown or same ids', () => {
    expect(placeNear(['a', 'b'], 'a', 'a', 'before')).toEqual(['a', 'b']);
    expect(placeNear(['a', 'b'], 'x', 'a', 'before')).toEqual(['a', 'b']);
  });
});

describe('moveVisible', () => {
  // Dec 13: Qvinterra (q) sat below five off-menu German whites (h1..h5).
  const order = ['a', 'b', 'h1', 'h2', 'h3', 'h4', 'h5', 'q'];
  const visible = new Set(['a', 'b', 'q']);

  it('jumps over hidden wines to the next one on screen', () => {
    expect(moveVisible(order, visible, 'q', -1)).toEqual(['a', 'q', 'b', 'h1', 'h2', 'h3', 'h4', 'h5']);
  });
  it('moves down past the next one on screen', () => {
    expect(moveVisible(order, visible, 'a', 1)).toEqual(['b', 'a', 'h1', 'h2', 'h3', 'h4', 'h5', 'q']);
  });
  it('says so when already first or last of what is shown', () => {
    expect(moveVisible(order, visible, 'a', -1)).toBeNull();
    expect(moveVisible(order, visible, 'q', 1)).toBeNull();
  });
  it('can move ten times in a row without getting stuck', () => {
    let o = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'];
    const all = new Set(o);
    for (let i = 0; i < 10; i++) o = moveVisible(o, all, 'k', -1) ?? o;
    expect(o[0]).toBe('k');
  });
});

describe('dropVisible', () => {
  const order = ['a', 'h1', 'b', 'c', 'h2', 'd'];
  it('puts the dragged wine before the wine that now follows it on screen', () => {
    expect(dropVisible(order, ['d', 'a', 'b', 'c'], 'd')).toEqual(['d', 'a', 'h1', 'b', 'c', 'h2']);
  });
  it('puts it after the last one when dropped at the end', () => {
    expect(dropVisible(order, ['b', 'c', 'd', 'a'], 'a')).toEqual(['h1', 'b', 'c', 'h2', 'd', 'a']);
  });
  it('keeps the order when nothing else is on screen', () => {
    expect(dropVisible(order, ['a'], 'a')).toEqual(order);
  });
});

describe('renumber', () => {
  it('gives 1, 2, 3... and lists only what changes', () => {
    const current = new Map([['a', 1], ['b', 6], ['c', 6]]);
    expect([...renumber(['a', 'b', 'c'], current)]).toEqual([['b', 2], ['c', 3]]);
  });
  it('heals doubles: no two wines share a number after a save', () => {
    const current = new Map([['a', 6], ['b', 6], ['c', 6]]);
    const out = renumber(['c', 'a', 'b'], current);
    expect(new Set(out.values()).size).toBe(3);
  });
});

describe('dropIndex', () => {
  it('counts the rows whose middle is above the pointer', () => {
    expect(dropIndex(5, [10, 30, 50])).toBe(0);
    expect(dropIndex(35, [10, 30, 50])).toBe(2);
    expect(dropIndex(99, [10, 30, 50])).toBe(3);
  });
});
