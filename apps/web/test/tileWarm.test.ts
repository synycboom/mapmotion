import { describe, expect, it } from 'vitest';
import { compileTrip } from '@mapmotion/engine';
import { tilesForPlayback } from '../lib/tileWarm';

const trip = compileTrip(
  'Trip',
  [
    { id: 'a', name: 'Tokyo', coordinate: [139.69, 35.69] },
    { id: 'b', name: 'San Francisco', coordinate: [-122.42, 37.77] },
  ] as never,
  { legModes: ['air'], format: { width: 1280, height: 720, fps: 30 } } as never,
);
const SRC = [{ tiles: ['https://t.example/{z}/{x}/{y}.pbf'], tileSize: 512, minzoom: 0, maxzoom: 14 }];

describe('tilesForPlayback', () => {
  it('lists unique tiles at both ends of the trip, capped', () => {
    const urls = tilesForPlayback(trip, SRC, [1280, 720]);
    expect(urls.length).toBeGreaterThan(10);
    expect(urls.length).toBeLessThanOrEqual(700);
    expect(new Set(urls).size).toBe(urls.length);
    const parse = (u: string) => u.match(/\/(\d+)\/(\d+)\/(\d+)\.pbf$/)!.slice(1).map(Number);
    for (const u of urls) {
      const [z, x, y] = parse(u);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(2 ** z!);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThan(2 ** z!);
    }
    // The first tiles are around Tokyo, where playback starts.
    const [z, x] = parse(urls[0]!);
    const lng = (x! / 2 ** z!) * 360 - 180;
    // It is the top-left tile of the first view, a few tiles from the centre.
    expect(Math.abs(lng - 139.69)).toBeLessThan((360 / 2 ** z!) * 6);
  });

  it('asks a 256-pixel source for one zoom deeper', () => {
    const a = tilesForPlayback(trip, SRC, [1280, 720])[0]!.split('/')[3];
    const b = tilesForPlayback(trip, [{ ...SRC[0]!, tileSize: 256, maxzoom: 20 }], [1280, 720])[0]!.split('/')[3];
    expect(Number(b)).toBe(Number(a) + 1);
  });
});
