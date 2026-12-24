import { describe, expect, it } from 'vitest';
import { compileTrip, fitToLength, tripSegments } from '../src';

const stops = [
  { id: 'a', name: 'Tokyo', coordinate: [139.69, 35.69] as [number, number] },
  { id: 'b', name: 'Kyoto', coordinate: [135.77, 35.01] as [number, number] },
  { id: 'c', name: 'Osaka', coordinate: [135.5, 34.69] as [number, number] },
  { id: 'd', name: 'Hiroshima', coordinate: [132.46, 34.39] as [number, number] },
];

describe('fit to a clip length', () => {
  const base = compileTrip('t', stops, {});
  const seg = tripSegments(base);
  it('hits the target exactly and keeps each part’s share', () => {
    const f = fitToLength(seg.dwells, seg.legs, 15000);
    expect(f.totalMs).toBe(15000);
    const before = seg.legs[0]! / seg.dwells[0]!;
    const after = f.legs[0]! / f.dwells[0]!;
    expect(after).toBeCloseTo(before, 1);
    // The compiler agrees when given the fitted times.
    const p = compileTrip('t', stops, { stopDwells: f.dwells, legDurations: f.legs });
    expect(p.format.durationMs).toBe(15000);
  });
  it('lands every cut on a half beat when given the beat', () => {
    const period = 500; // 120 BPM
    const f = fitToLength(seg.dwells, seg.legs, 10000, { periodMs: period });
    for (const d of [...f.dwells, ...f.legs]) expect(d % (period / 2)).toBe(0);
    expect(Math.abs(f.totalMs - 10000)).toBeLessThanOrEqual(period / 4 + 1);
  });
  it('never squeezes a part below its minimum', () => {
    const f = fitToLength(seg.dwells, seg.legs, 2000);
    expect(Math.min(...f.dwells)).toBeGreaterThanOrEqual(300);
    expect(Math.min(...f.legs)).toBeGreaterThanOrEqual(700);
  });
});
