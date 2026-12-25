import { describe, expect, it } from 'vitest';
import { compileTrip, countryVisits, countriesAt, recapTotals, flagEmoji, WORLD_COUNTRIES } from '../src';

// Toy "countries": west of lng 5 is AAA, 5–10 is BBB, east of 10 is CCC.
const lookup = ([lng]: [number, number]) => (lng < 5 ? 'AAA' : lng < 10 ? 'BBB' : 'CCC');

describe('recap', () => {
  const p = compileTrip('t', [
    { name: 'A', coordinate: [0, 0] },
    { name: 'B', coordinate: [4, 0] },
    { name: 'C', coordinate: [14, 0] },
  ], { legModes: ['car', 'air'], endHoldMs: 4000 });
  it('finds countries in the order the route reaches them', () => {
    const v = countryVisits(p, lookup);
    expect(v.map((x) => x.code)).toEqual(['AAA', 'CCC']);
    expect(v[0]!.tMs).toBe(0);
    // The flight A→… lands in CCC and passes over BBB, which doesn't count.
    expect(v.map((x) => x.code)).not.toContain('BBB');
  });
  it('a road trip counts the countries it crosses', () => {
    const road = compileTrip('t', [
      { name: 'A', coordinate: [0, 0] },
      { name: 'C', coordinate: [14, 0] },
    ], { legModes: ['car'] });
    const v = countryVisits(road, lookup);
    expect(v.map((x) => x.code)).toEqual(['AAA', 'BBB', 'CCC']);
    expect(v[2]!.tMs).toBeGreaterThan(v[1]!.tMs);
    expect(countriesAt(v, road.routes[0]!.startMs)).toEqual(['AAA']);
  });
  it('totals, with your own numbers winning', () => {
    const v = countryVisits(p, lookup);
    const t = recapTotals(p, v);
    expect(t.countries).toBe(2);
    expect(t.flights).toBe(1);
    expect(t.places).toBe(3);
    expect(t.worldShare).toBeCloseTo((2 / WORLD_COUNTRIES) * 100);
    expect(t.meters).toBeGreaterThan(1_500_000);
    const o = recapTotals(p, v, { km: 42000, countries: 31 });
    expect(o.meters).toBe(42_000_000);
    expect(o.countries).toBe(31);
  });
  it('the end hold lengthens the video', () => {
    const q = compileTrip('t', [{ name: 'A', coordinate: [0, 0] }, { name: 'B', coordinate: [4, 0] }]);
    const r = compileTrip('t', [{ name: 'A', coordinate: [0, 0] }, { name: 'B', coordinate: [4, 0] }], { endHoldMs: 3000 });
    expect(r.format.durationMs - q.format.durationMs).toBe(3000);
  });
  it('flags', () => {
    expect(flagEmoji('th')).toBe('🇹🇭');
    expect(flagEmoji('-99')).toBe('');
  });
});
