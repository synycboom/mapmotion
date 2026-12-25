/**
 * Stay-limit calculators: the Schengen and Turkey "90 days in any 180" rule,
 * and the CA-4 (Guatemala, El Salvador, Honduras, Nicaragua) shared 90 days.
 *
 * Dates are calendar days ('YYYY-MM-DD'); the day you arrive and the day you
 * leave both count as days of stay, as the Schengen Borders Code says.
 * Pure functions on day numbers, so they're easy to test.
 */

export interface Stay {
  /** First day in the area, 'YYYY-MM-DD'. */
  entry: string;
  /** Last day in the area (the day you leave), 'YYYY-MM-DD'. */
  exit: string;
}

export interface RollingRule {
  limit: number;
  window: number;
}
export const SCHENGEN_RULE: RollingRule = { limit: 90, window: 180 };
export const TURKEY_RULE: RollingRule = { limit: 90, window: 180 };
export const CA4_LIMIT = 90;

/** Countries in the Schengen area (ISO alpha-3), as of 2025. */
export const SCHENGEN_COUNTRIES = [
  'AUT', 'BEL', 'BGR', 'HRV', 'CZE', 'DNK', 'EST', 'FIN', 'FRA', 'DEU', 'GRC', 'HUN', 'ISL', 'ITA', 'LVA',
  'LIE', 'LTU', 'LUX', 'MLT', 'NLD', 'NOR', 'POL', 'PRT', 'ROU', 'SVK', 'SVN', 'ESP', 'SWE', 'CHE',
];
export const CA4_COUNTRIES = ['GTM', 'SLV', 'HND', 'NIC'];

const DAY = 86_400_000;
export function dayNumber(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return NaN;
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY);
}
export function isoDay(n: number): string {
  return new Date(n * DAY).toISOString().slice(0, 10);
}

function normalise(stays: readonly Stay[]): [number, number][] {
  return stays
    .map((s) => [dayNumber(s.entry), dayNumber(s.exit)] as [number, number])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b >= a)
    .sort((x, y) => x[0] - y[0]);
}

/** Set of days spent in the area (overlapping stays count once). */
function daySet(stays: readonly Stay[]): Set<number> {
  const set = new Set<number>();
  for (const [a, b] of normalise(stays)) for (let d = a; d <= b; d++) set.add(d);
  return set;
}

/** Days of stay in the window that ends on `date` (inclusive). */
export function daysUsed(stays: readonly Stay[], date: string, rule: RollingRule = SCHENGEN_RULE): number {
  const end = dayNumber(date);
  const days = daySet(stays);
  let n = 0;
  for (let d = end - rule.window + 1; d <= end; d++) if (days.has(d)) n++;
  return n;
}

export interface RollingReport {
  /** Days used in the 180 days ending on `date`. */
  used: number;
  remaining: number;
  /** Over the limit on this date. */
  over: boolean;
  /**
   * Arriving on `date` (or staying on, if you're there), the last day you
   * can still be there without going over. Null when you can't enter at all.
   */
  stayUntil: string | null;
  /** The first day from `date` on when you can enter for at least one day. */
  earliestEntry: string;
  /** Day with the most days used in its window, among your stays, and the count. */
  busiest: { date: string; used: number } | null;
  /** Days used for each of the 180 days ending on `date`, oldest first, for a chart. */
  series: { date: string; used: number; inArea: boolean }[];
}

export function rollingReport(stays: readonly Stay[], date: string, rule: RollingRule = SCHENGEN_RULE): RollingReport {
  const today = dayNumber(date);
  const days = daySet(stays);
  const usedOn = (end: number, extra?: Set<number>) => {
    let n = 0;
    for (let d = end - rule.window + 1; d <= end; d++) if (days.has(d) || extra?.has(d)) n++;
    return n;
  };
  const used = usedOn(today);
  // Stay on from `today`, one day at a time, while every day stays legal.
  let stayUntil: string | null = null;
  {
    const extra = new Set<number>();
    let d = today;
    while (d < today + rule.limit + rule.window) {
      extra.add(d);
      if (usedOn(d, extra) > rule.limit) break;
      stayUntil = isoDay(d);
      d++;
    }
  }
  let earliest = today;
  while (usedOn(earliest, new Set([earliest])) > rule.limit && earliest < today + rule.window) earliest++;
  let busiest: { date: string; used: number } | null = null;
  for (const d of days) {
    const u = usedOn(d);
    if (!busiest || u > busiest.used) busiest = { date: isoDay(d), used: u };
  }
  const series = Array.from({ length: rule.window }, (_, i) => {
    const d = today - rule.window + 1 + i;
    return { date: isoDay(d), used: usedOn(d), inArea: days.has(d) };
  });
  return {
    used,
    remaining: Math.max(0, rule.limit - used),
    over: used > rule.limit,
    stayUntil,
    earliestEntry: isoDay(earliest),
    busiest,
    series,
  };
}

export interface Ca4Report {
  /** Days used in the current (or latest) stay in the region. */
  used: number;
  remaining: number;
  /** Last day of the 90, counting from the stay's first day. */
  lastDay: string | null;
  over: boolean;
}

/**
 * CA-4: one 90-day allowance for the four countries together, counted from
 * the day you first enter any of them. Stays that touch (leaving one CA-4
 * country for another) are one stay.
 */
export function ca4Report(stays: readonly Stay[], date: string): Ca4Report {
  const today = dayNumber(date);
  const spans = normalise(stays);
  // Merge stays that touch or overlap into one stay in the region.
  const merged: [number, number][] = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && s[0] <= last[1] + 1) last[1] = Math.max(last[1], s[1]);
    else merged.push([...s]);
  }
  const current = [...merged].reverse().find(([a]) => a <= today) ?? null;
  if (!current) return { used: 0, remaining: CA4_LIMIT, lastDay: null, over: false };
  const end = Math.min(today, current[1]);
  const used = end - current[0] + 1;
  return {
    used,
    remaining: Math.max(0, CA4_LIMIT - used),
    lastDay: isoDay(current[0] + CA4_LIMIT - 1),
    over: used > CA4_LIMIT,
  };
}

/** An iCalendar file with one all-day reminder per entry. */
export function icsFile(events: readonly { date: string; title: string; description?: string }[], stamp = '20260101T000000Z'): string {
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MapMotion//Stay calculator//EN', 'CALSCALE:GREGORIAN'];
  events.forEach((e, i) => {
    const d = e.date.replace(/-/g, '');
    const next = isoDay(dayNumber(e.date) + 1).replace(/-/g, '');
    lines.push(
      'BEGIN:VEVENT',
      `UID:mapmotion-stay-${d}-${i}@mapmotion`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${d}`,
      `DTEND;VALUE=DATE:${next}`,
      `SUMMARY:${esc(e.title)}`,
      ...(e.description ? [`DESCRIPTION:${esc(e.description)}`] : []),
      'BEGIN:VALARM',
      'TRIGGER:-P3D',
      'ACTION:DISPLAY',
      `DESCRIPTION:${esc(e.title)}`,
      'END:VALARM',
      'END:VEVENT',
    );
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
