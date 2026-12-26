import { describe, expect, it } from 'vitest';
import {
  fillRings, distanceToLand, nearestWater, seaPath, smoothPath, planSeaGrid,
  seaRouteOnGrid, toWorld, fromWorld, type WaterGrid,
} from '../src';

function grid(w: number, h: number, fill = 1): WaterGrid {
  return { width: w, height: h, water: new Uint8Array(w * h).fill(fill) };
}
const at = (g: WaterGrid, x: number, y: number) => g.water[Math.floor(y) * g.width + Math.floor(x)];

describe('sea lanes', () => {
  it('fills a polygon with the even-odd rule, holes included', () => {
    const g = grid(20, 20, 0);
    fillRings(g, [
      [[2, 2], [18, 2], [18, 18], [2, 18]],
      [[8, 8], [12, 8], [12, 12], [8, 12]],
    ]);
    expect(at(g, 3, 3)).toBe(1);
    expect(at(g, 10, 10)).toBe(0);
    expect(at(g, 1, 1)).toBe(0);
    expect(g.water.reduce((s, v) => s + v, 0)).toBe(16 * 16 - 16);
  });

  it('respects the clip box', () => {
    const g = grid(20, 20, 0);
    fillRings(g, [[[0, 0], [20, 0], [20, 20], [0, 20]]], [0, 0, 10, 20]);
    expect(at(g, 5, 5)).toBe(1);
    expect(at(g, 15, 5)).toBe(0);
  });

  it('measures distance to land', () => {
    const g = grid(11, 1);
    g.water[0] = 0;
    const d = distanceToLand(g);
    expect(d[0]).toBe(0);
    expect(d[5]).toBe(5);
  });

  it('snaps a port on land to the nearest water', () => {
    const g = grid(10, 10, 0);
    g.water[3 * 10 + 7] = 1;
    expect(nearestWater(g, [2, 3])).toEqual([7, 3]);
  });

  it('goes round a wall through its gap and never crosses land', () => {
    const g = grid(60, 40);
    // A wall down the middle with a gap near the bottom.
    for (let y = 0; y < 34; y++) for (let x = 28; x < 32; x++) g.water[y * 60 + x] = 0;
    const path = seaPath(g, [5, 5], [55, 5])!;
    expect(path).not.toBeNull();
    expect(path[0]).toEqual([5, 5]);
    expect(path[path.length - 1]).toEqual([55, 5]);
    // Dense check along every segment: water all the way.
    for (let i = 1; i < path.length; i++) {
      const [x0, y0] = path[i - 1]!, [x1, y1] = path[i]!;
      for (let t = 0; t <= 1; t += 0.01) {
        expect(at(g, Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t))).toBe(1);
      }
    }
    // It had to dip below the wall.
    expect(Math.max(...path.map((p) => p[1]))).toBeGreaterThanOrEqual(34);
    // Pulled straight: a handful of corners, not a pixel staircase.
    expect(path.length).toBeLessThan(10);
  });

  it('returns null when two waters are not joined', () => {
    const g = grid(30, 30);
    for (let y = 0; y < 30; y++) g.water[y * 30 + 15] = 0;
    expect(seaPath(g, [3, 3], [27, 3])).toBeNull();
  });

  it('smooths corners but keeps the ends', () => {
    const s = smoothPath([[0, 0], [10, 0], [10, 10]] as [number, number][], 2);
    expect(s[0]).toEqual([0, 0]);
    expect(s[s.length - 1]).toEqual([10, 10]);
    expect(s.length).toBeGreaterThan(3);
  });

  it('round-trips world coordinates', () => {
    const p = fromWorld(toWorld([100.5, 13.75]));
    expect(p[0]).toBeCloseTo(100.5, 6);
    expect(p[1]).toBeCloseTo(13.75, 6);
  });

  it('plans a small tile set at a high zoom for a short crossing', () => {
    const plan = planSeaGrid([98.39, 7.88], [98.77, 7.74])!; // Phuket → Phi Phi
    expect(plan.zoom).toBeGreaterThanOrEqual(9);
    expect(plan.tiles.length).toBeLessThanOrEqual(16);
    expect(plan.width).toBeGreaterThan(100);
  });

  it('plans a long crossing at a low zoom and across the date line', () => {
    const plan = planSeaGrid([174.76, -36.85], [-149.57, -17.53])!; // Auckland → Tahiti
    expect(plan.zoom).toBeLessThanOrEqual(5);
    expect(plan.box[2] - plan.box[0]).toBeLessThan(0.5);
  });

  it('routes on an all-water grid and ends exactly at the ports', () => {
    const a: [number, number] = [10, 40], b: [number, number] = [12, 41];
    const plan = planSeaGrid(a, b)!;
    const g = grid(plan.width, plan.height);
    const route = seaRouteOnGrid(plan, g, a, b)!;
    expect(route[0]).toEqual(a);
    expect(route[route.length - 1]).toEqual(b);
    for (const p of route) {
      expect(p[0]).toBeGreaterThan(9.5);
      expect(p[0]).toBeLessThan(12.5);
    }
  });
});
