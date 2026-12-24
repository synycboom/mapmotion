import { describe, expect, it } from 'vitest';
import { greatCircleArc, unwrapLng, wrapLng } from '../src/geo';
import { flyInterpolate } from '../src/camera';
import { compileTrip } from '../src/compile';

const TOKYO: [number, number] = [139.6917, 35.6895];
const SF: [number, number] = [-122.4194, 37.7749];

describe('crossing the antimeridian', () => {
  it('keeps a flight arc continuous instead of jumping across the map', () => {
    const arc = greatCircleArc(TOKYO, SF, 96);
    for (let i = 1; i < arc.length; i++) {
      expect(Math.abs(arc[i]![0] - arc[i - 1]![0])).toBeLessThan(10);
    }
    expect(arc[0]![0]).toBeCloseTo(TOKYO[0]);
    // The end is San Francisco, one world to the east.
    expect(wrapLng(arc.at(-1)![0])).toBeCloseTo(SF[0]);
    expect(arc.at(-1)![1]).toBeCloseTo(SF[1]);
    // It goes over the Pacific: every point is east of Tokyo.
    expect(arc.every((p) => p[0] >= TOKYO[0] - 1e-6)).toBe(true);
  });

  it('leaves arcs that do not cross the line as they were', () => {
    const arc = greatCircleArc([100.5, 13.75], [-0.13, 51.5], 32);
    expect(arc.every((p) => p[0] >= -180 && p[0] <= 180)).toBe(true);
    expect(arc.at(-1)![0]).toBeCloseTo(-0.13);
  });

  it('flies the camera over the Pacific, not the long way round', () => {
    const from = { center: TOKYO, zoom: 4, bearing: 0, pitch: 0 };
    const to = { center: SF, zoom: 4, bearing: 0, pitch: 0 };
    for (const t of [0.25, 0.5, 0.75]) {
      const c = flyInterpolate(from, to, t).center;
      // East of Tokyo or west of San Francisco: over the Pacific.
      expect(c[0] > TOKYO[0] || c[0] < SF[0]).toBe(true);
      expect(c[0]).toBeGreaterThanOrEqual(-180);
      expect(c[0]).toBeLessThan(180);
    }
  });

  it('unwraps and wraps longitudes', () => {
    expect(unwrapLng(-170, 170)).toBe(190);
    expect(unwrapLng(170, -170)).toBe(-190);
    expect(unwrapLng(10, 0)).toBe(10);
    expect(wrapLng(190)).toBe(-170);
    expect(wrapLng(-190)).toBe(170);
  });

  it('compiles a Tokyo to San Francisco flight that stays continuous', () => {
    const p = compileTrip('t', [
      { id: 'a', name: 'Tokyo', coordinate: TOKYO },
      { id: 'b', name: 'San Francisco', coordinate: SF },
    ] as never, { legModes: ['air'] } as never);
    const route = p.routes[0]!;
    for (let i = 1; i < route.coordinates.length; i++) {
      expect(Math.abs(route.coordinates[i]![0] - route.coordinates[i - 1]![0])).toBeLessThan(10);
    }
  });
});
