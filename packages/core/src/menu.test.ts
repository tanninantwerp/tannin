import { describe, expect, it } from 'vitest';
import { AFTERHOURS_UNTIL, LAST_CALL_KITCHEN, brusselsMinutes, serviceAt } from './menu';

// December: Brussels is UTC+1. July: UTC+2.
const winter = (hhmm: string, day = '2026-12-14') => new Date(`${day}T${hhmm}:00+01:00`);
const summer = (hhmm: string) => new Date(`2026-07-10T${hhmm}:00+02:00`);

describe('serviceAt', () => {
  it('keeps the times the printed card uses', () => {
    expect(LAST_CALL_KITCHEN).toBe('21:30');
    expect(AFTERHOURS_UNTIL).toBe('06:00');
  });

  it('serves the kitchen card until 21:29', () => {
    for (const t of ['06:00', '12:00', '17:00', '21:00', '21:29']) {
      expect(serviceAt(winter(t)), t).toBe('kitchen');
    }
  });

  it('switches to the afterhours card at 21:30', () => {
    for (const t of ['21:30', '21:31', '22:45', '23:59']) {
      expect(serviceAt(winter(t)), t).toBe('afterhours');
    }
  });

  it('stays on the afterhours card after midnight', () => {
    // Before the fix, 00:00 to 05:59 went back to the kitchen card.
    for (const t of ['00:00', '00:30', '01:00', '02:23', '05:59']) {
      expect(serviceAt(winter(t, '2026-12-15')), t).toBe('afterhours');
    }
  });

  it('goes by Brussels time, not the device zone', () => {
    // 21:30 Brussels is 20:30 UTC in winter and 19:30 UTC in summer.
    expect(serviceAt(new Date('2026-12-14T20:29:00Z'))).toBe('kitchen');
    expect(serviceAt(new Date('2026-12-14T20:30:00Z'))).toBe('afterhours');
    expect(serviceAt(summer('21:29'))).toBe('kitchen');
    expect(serviceAt(summer('21:30'))).toBe('afterhours');
    expect(serviceAt(summer('01:15'))).toBe('afterhours');
  });

  it('switches on the nights the clocks change', () => {
    // Clocks go back on 25 Oct 2026 and forward on 28 Mar 2027.
    expect(serviceAt(new Date('2026-10-25T20:30:00Z'))).toBe('afterhours'); // 21:30 CET
    expect(serviceAt(new Date('2027-03-28T19:30:00Z'))).toBe('afterhours'); // 21:30 CEST
    expect(serviceAt(new Date('2027-03-28T19:29:00Z'))).toBe('kitchen');
  });
});

describe('brusselsMinutes', () => {
  it('writes midnight as 0, never 24', () => {
    expect(brusselsMinutes(winter('00:05', '2026-12-15'))).toBe(5);
    expect(brusselsMinutes(winter('21:30'))).toBe(21 * 60 + 30);
  });
});
