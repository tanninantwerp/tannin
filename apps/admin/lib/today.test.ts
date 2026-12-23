import { describe, expect, it } from 'vitest';
import { bandMinutes, comingUp, todayBand } from './today';

const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: '17:00', closes: '00:00', lastSeating: '21:30', closed: weekday === 0 }));
// 2026-12-23 is a Wednesday; Brussels is UTC+1 in winter.
const at = (hhmm: string, day = '2026-12-23') => new Date(`${day}T${hhmm}:00+01:00`);

describe('todayBand', () => {
  it('says the kitchen is open in the evening', () => {
    const b = todayBand(week as never, [], '21:30', at('19:48'));
    expect(b.title).toBe('Wednesday 23 December');
    expect(b.open).toBe(true);
    expect(b.line).toBe('Open now, kitchen until 21:30, then afterhours until midnight.');
  });
  it('switches to afterhours after last call', () => {
    expect(todayBand(week as never, [], '21:30', at('22:10')).line).toBe('Open now, afterhours until midnight.');
  });
  it('keeps the evening after midnight', () => {
    const b = todayBand(week as never, [], '21:30', at('00:30', '2026-12-24'));
    expect(b.date).toBe('2026-12-23');
    expect(b.line).toBe('Closed for tonight.');
  });
  it('before opening', () => {
    expect(todayBand(week as never, [], '21:30', at('11:00')).line).toBe('Opens at 17:00, kitchen until 21:30.');
  });
  it('uses a closure with its note', () => {
    const b = todayBand(week as never, [{ date: '2026-12-23', closed: true, opens: null, closes: null, note: 'Christmas' }], '21:30', at('18:00'));
    expect(b.closed).toBe(true);
    expect(b.line).toBe('Closed today: Christmas.');
  });
  it('a closed weekday', () => {
    expect(todayBand(week as never, [], '21:30', at('18:00', '2026-12-27')).line).toBe('Closed today.');
  });
});

describe('bandMinutes and comingUp', () => {
  it('counts small hours after midnight', () => {
    expect(bandMinutes('01:00')).toBe(25 * 60);
    expect(bandMinutes('17:00')).toBe(17 * 60);
  });
  it('lists the next closures', () => {
    const list = comingUp(
      [
        { date: '2026-12-24', closed: true, opens: null, closes: null, note: 'Christmas' },
        { date: '2026-12-31', closed: false, opens: '17:00', closes: '02:00', note: null },
        { date: '2027-02-01', closed: true, opens: null, closes: null, note: null },
      ],
      '2026-12-23',
      10,
    );
    expect(list.map((x) => x.text)).toEqual(['Closed tomorrow, Christmas', 'Thu 31 Dec: 17:00 to 02:00']);
  });
});
