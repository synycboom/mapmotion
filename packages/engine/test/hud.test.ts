import { describe, expect, it } from 'vitest';
import { compileTrip, formatDistance, formatDuration, legMeters, popLabelsAt, sceneAt, tripCounterAt } from '../src';

const stops = [
  { id: 'a', name: 'Paris', coordinate: [2.3522, 48.8566] as [number, number] },
  { id: 'b', name: 'Berlin', coordinate: [13.405, 52.52] as [number, number] },
  { id: 'c', name: 'Prague', coordinate: [14.4378, 50.0755] as [number, number] },
];

describe('trip counter', () => {
  const p = compileTrip('t', stops, { legModes: ['air', 'train'] });
  it('starts at zero and ends at the whole trip', () => {
    const start = tripCounterAt(p, sceneAt(p, 0));
    const end = tripCounterAt(p, sceneAt(p, p.format.durationMs));
    expect(start.meters).toBe(0);
    expect(end.meters).toBeCloseTo(end.totalMeters, 0);
    // Paris to Berlin is about 880 km, Berlin to Prague about 280 km.
    expect(end.totalMeters / 1000).toBeGreaterThan(1050);
    expect(end.totalMeters / 1000).toBeLessThan(1300);
    expect(end.seconds).toBeGreaterThan(3600);
  });
  it('only ever counts up', () => {
    let last = -1;
    for (let t = 0; t <= p.format.durationMs; t += 100) {
      const c = tripCounterAt(p, sceneAt(p, t));
      expect(c.meters).toBeGreaterThanOrEqual(last - 1e-6);
      last = c.meters;
    }
  });
  it("uses the router's figures when it has them", () => {
    const r = { ...p.routes[0]!, distanceMeters: 1234567 };
    expect(legMeters(r)).toBe(1234567);
  });
});

describe('pop-in place labels', () => {
  const p = compileTrip('t', stops, { legModes: ['air', 'train'] });
  it('shows each stop while the camera is there, and the last to the end', () => {
    const names = (t: number) => popLabelsAt(p, t).filter((l) => l.opacity > 0.5).map((l) => l.text);
    expect(names(p.markers[0]!.enterMs + 600)).toEqual(['Paris']);
    expect(names(p.routes[0]!.startMs + 1000)).toEqual([]);
    expect(names(p.markers[1]!.enterMs + 600)).toEqual(['Berlin']);
    expect(names(p.format.durationMs)).toEqual(['Prague']);
  });
  it('overshoots a little as it pops', () => {
    const m = p.markers[1]!;
    const scales = [100, 200, 300, 400].map((d) => popLabelsAt(p, m.enterMs + d).find((l) => l.text === 'Berlin')!.scale);
    expect(Math.max(...scales)).toBeGreaterThan(1);
  });
});

describe('formatting', () => {
  it('reads naturally', () => {
    expect(formatDistance(1234567, 'km')).toBe('1,235 km');
    expect(formatDistance(1609344, 'mi')).toBe('1,000 mi');
    expect(formatDuration(45 * 60)).toBe('45 min');
    expect(formatDuration(3 * 3600 + 600)).toBe('3 h 10 min');
    expect(formatDuration(52 * 3600)).toBe('2 d 4 h');
  });
});
