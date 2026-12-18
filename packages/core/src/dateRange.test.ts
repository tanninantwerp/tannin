import { describe, expect, it } from 'vitest';
import {
  addDaysISO,
  datesBetween,
  eventIsUpcoming,
  groupDateRuns,
  hoursExceptionKey,
  MAX_RANGE_DAYS,
  rangeLength,
} from './dateRange';

describe('datesBetween', () => {
  it('gives one day when there is no end', () => {
    expect(datesBetween('2026-12-24')).toEqual(['2026-12-24']);
    expect(datesBetween('2026-12-24', '')).toEqual(['2026-12-24']);
    expect(datesBetween('2026-12-24', '2026-12-20')).toEqual(['2026-12-24']);
  });

  it('counts across a month, a year and a clock change', () => {
    expect(datesBetween('2026-12-30', '2027-01-02')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
    expect(datesBetween('2027-03-27', '2027-03-29')).toEqual(['2027-03-27', '2027-03-28', '2027-03-29']);
    expect(datesBetween('2028-02-28', '2028-03-01')).toHaveLength(3);
  });

  it('stops at a year', () => {
    expect(datesBetween('2027-01-01', '2030-01-01')).toHaveLength(MAX_RANGE_DAYS);
  });

  it('is empty without a start', () => {
    expect(datesBetween('')).toEqual([]);
  });
});

describe('rangeLength / addDaysISO', () => {
  it('counts both ends', () => {
    expect(rangeLength('2026-12-24')).toBe(1);
    expect(rangeLength('2026-12-24', '2026-12-26')).toBe(3);
    expect(rangeLength('2027-03-27', '2027-04-02')).toBe(7);
    expect(addDaysISO('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('groupDateRuns', () => {
  const row = (date: string, closed = true, note: string | null = null, opens: string | null = null, closes: string | null = null) => ({
    date,
    closed,
    opens,
    closes,
    note,
  });

  it('joins back-to-back days that read the same', () => {
    const runs = groupDateRuns(
      [row('2026-12-26'), row('2026-12-24'), row('2026-12-25'), row('2026-12-31'), row('2027-01-01')],
      hoursExceptionKey,
    );
    expect(runs.map((r) => [r.from, r.to, r.rows.length])).toEqual([
      ['2026-12-24', '2026-12-26', 3],
      ['2026-12-31', '2027-01-01', 2],
    ]);
  });

  it('keeps days apart when the hours or the note differ', () => {
    const runs = groupDateRuns(
      [
        row('2027-02-01', true, 'Holiday'),
        row('2027-02-02', true, 'Holiday'),
        row('2027-02-03', true, 'Private event'),
        row('2027-02-04', false, null, '17:00', '23:00'),
        row('2027-02-05', false, null, '17:00', '22:00'),
      ],
      hoursExceptionKey,
    );
    expect(runs.map((r) => [r.from, r.to])).toEqual([
      ['2027-02-01', '2027-02-02'],
      ['2027-02-03', '2027-02-03'],
      ['2027-02-04', '2027-02-04'],
      ['2027-02-05', '2027-02-05'],
    ]);
  });
});

describe('eventIsUpcoming', () => {
  it('keeps an event until its last day', () => {
    const today = '2027-02-13';
    expect(eventIsUpcoming({ startsOn: '2027-02-12', endsOn: '2027-02-14' }, today)).toBe(true);
    expect(eventIsUpcoming({ startsOn: '2027-02-12', endsOn: null }, today)).toBe(false);
    expect(eventIsUpcoming({ startsOn: '2027-02-10', endsOn: '2027-02-12' }, today)).toBe(false);
    expect(eventIsUpcoming({ startsOn: null, endsOn: null }, today)).toBe(true);
    expect(eventIsUpcoming({ startsOn: '2027-02-13', endsOn: null }, today)).toBe(true);
  });
});
