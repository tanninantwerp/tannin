import { describe, expect, it } from 'vitest';
import { stillHolding } from './holdToDrag';

describe('stillHolding', () => {
  it('a resting finger is a hold, a moving one is a scroll', () => {
    expect(stillHolding(3, 4)).toBe(true);
    expect(stillHolding(0, 12)).toBe(false);
  });
});
