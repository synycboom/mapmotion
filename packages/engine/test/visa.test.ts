import { describe, expect, it } from 'vitest';
import { daysUsed, rollingReport, ca4Report, icsFile, dayNumber, isoDay } from '../src';

describe('Schengen 90/180', () => {
  it('counts entry and exit days', () => {
    expect(daysUsed([{ entry: '2025-01-01', exit: '2025-01-10' }], '2025-01-10')).toBe(10);
  });
  it('only the last 180 days count', () => {
    const stays = [{ entry: '2025-01-01', exit: '2025-03-01' }]; // 60 days
    expect(daysUsed(stays, '2025-03-01')).toBe(60);
    // 2025-06-29 is day 180 counting back to 2025-01-01 inclusive.
    expect(daysUsed(stays, '2025-06-29')).toBe(60);
    expect(daysUsed(stays, '2025-06-30')).toBe(59);
    expect(daysUsed(stays, '2025-08-30')).toBe(0);
  });
  it('90 days used means you must leave, and shows when you can come back', () => {
    const stays = [{ entry: '2025-01-01', exit: '2025-03-31' }]; // 90 days
    const r = rollingReport(stays, '2025-04-01');
    expect(r.used).toBe(90);
    expect(r.remaining).toBe(0);
    expect(r.stayUntil).toBeNull();
    // Jan 1 drops out of the window on Jun 30 (180 days on from Jan 1 is Jun 29).
    expect(r.earliestEntry).toBe('2025-06-30');
    expect(r.busiest).toEqual({ date: '2025-03-31', used: 90 });
  });
  it('a fresh traveller can stay 90 days', () => {
    const r = rollingReport([], '2025-05-01');
    expect(r.stayUntil).toBe(isoDay(dayNumber('2025-05-01') + 89));
    expect(r.series).toHaveLength(180);
  });
  it('a stay limited by an earlier trip', () => {
    // 30 days in Feb–Mar, then entering 1 June: 60 more until the Feb days age out…
    const stays = [{ entry: '2025-02-01', exit: '2025-03-02' }];
    const r = rollingReport(stays, '2025-06-01');
    expect(r.used).toBe(30);
    expect(r.stayUntil).not.toBeNull();
    // Rolling, so it can be more than 60 days as old days drop out.
    expect(dayNumber(r.stayUntil!) - dayNumber('2025-06-01') + 1).toBeGreaterThanOrEqual(60);
  });
});

describe('CA-4', () => {
  it('one stay across the four countries', () => {
    const stays = [{ entry: '2025-01-01', exit: '2025-01-20' }, { entry: '2025-01-21', exit: '2025-02-15' }];
    const r = ca4Report(stays, '2025-02-15');
    expect(r.used).toBe(46);
    expect(r.remaining).toBe(44);
    expect(r.lastDay).toBe('2025-03-31');
  });
});

describe('ics', () => {
  it('writes an all-day event with a reminder', () => {
    const s = icsFile([{ date: '2025-06-30', title: 'Schengen: you can enter again' }]);
    expect(s).toContain('DTSTART;VALUE=DATE:20250630');
    expect(s).toContain('DTEND;VALUE=DATE:20250701');
    expect(s).toContain('BEGIN:VALARM');
    expect(s.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
});
