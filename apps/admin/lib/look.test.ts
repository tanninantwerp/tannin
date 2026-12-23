import { describe, expect, it } from 'vitest';
import { otherPath } from './look';

describe('otherPath', () => {
  it('goes from new to old and back on the same screen', () => {
    expect(otherPath('/')).toBe('/v2');
    expect(otherPath('/wine')).toBe('/v2/wine');
    expect(otherPath('/v2')).toBe('/');
    expect(otherPath('/v2/stock/scan')).toBe('/stock/scan');
  });
});
