import { describe, expect, it } from 'vitest';
import { antwerpDate, isoAddDays, reportDay, reportRecipients, utcWindow } from './voucherSales';

describe('voucher sales helpers', () => {
  it('counts calendar days across months and years', () => {
    expect(isoAddDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(isoAddDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('reads the Antwerp date, not the UTC one', () => {
    // 23:30 UTC on 9 December is already 10 December in Antwerp (UTC+1).
    expect(antwerpDate(new Date('2026-12-09T23:30:00Z'))).toBe('2026-12-10');
    // 22:30 UTC on 30 June is 00:30 on 1 July in summer time (UTC+2).
    expect(antwerpDate(new Date('2026-06-30T22:30:00Z'))).toBe('2026-07-01');
  });

  it('takes yesterday by default, at the 07:00 UTC run', () => {
    expect(reportDay(null, new Date('2026-12-10T07:00:00Z'))).toBe('2026-12-09');
    expect(reportDay('', new Date('2026-12-10T07:00:00Z'))).toBe('2026-12-09');
    expect(reportDay('2026-12-08', new Date())).toBe('2026-12-08');
    expect(reportDay('8/12/2026', new Date())).toBeNull();
  });

  it('asks the database for a window wide enough for the whole Antwerp day', () => {
    const { from, to } = utcWindow('2026-12-09');
    // Antwerp's 9 December runs from 23:00 UTC on the 8th to 23:00 UTC on the 9th.
    expect(from <= '2026-12-08T23:00:00Z').toBe(true);
    expect(to >= '2026-12-09T23:00:00Z').toBe(true);
  });

  it('reads the recipients secret however it was typed', () => {
    expect(reportRecipients('a@x.be, B@y.com;a@x.be  c@z.org')).toEqual(['a@x.be', 'b@y.com', 'c@z.org']);
    expect(reportRecipients('')).toEqual([]);
    expect(reportRecipients(undefined)).toEqual([]);
    expect(reportRecipients('not-an-address')).toEqual([]);
  });
});
