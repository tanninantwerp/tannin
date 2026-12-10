import { describe, expect, it } from 'vitest';
import { badgeCount, badgeLabel } from './vouchersSeen';

describe('new vouchers badge', () => {
  it('reads the count the database sends back', () => {
    expect(badgeCount(3)).toBe(3);
    expect(badgeCount('4')).toBe(4);
    expect(badgeCount(0)).toBe(0);
    expect(badgeCount(null)).toBe(0);
    expect(badgeCount(undefined)).toBe(0);
    expect(badgeCount(-2)).toBe(0);
  });

  it('shows up to 9, then 9+', () => {
    expect(badgeLabel(1)).toBe('1');
    expect(badgeLabel(9)).toBe('9');
    expect(badgeLabel(10)).toBe('9+');
  });
});
