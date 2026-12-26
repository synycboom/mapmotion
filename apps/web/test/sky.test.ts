import { describe, expect, it } from 'vitest';
import { skyColorsFor } from '../lib/mapAppearance';

const lum = (h: string) => {
  const n = parseInt(h.slice(1), 16);
  return 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
};

describe('skyColorsFor', () => {
  it('gives a light map a soft blue sky that fades to a light horizon', () => {
    const c = skyColorsFor([242, 239, 233]);
    expect(lum(c.sky)).toBeGreaterThan(150);
    expect(parseInt(c.sky.slice(5, 7), 16)).toBeGreaterThan(parseInt(c.sky.slice(1, 3), 16)); // bluer than red
    expect(lum(c.horizon)).toBeGreaterThan(lum(c.sky));
  });
  it('gives a dark map a night sky that is dark but never black', () => {
    const c = skyColorsFor([20, 28, 43]);
    expect(lum(c.sky)).toBeLessThan(60);
    expect(lum(c.sky)).toBeGreaterThan(10);
    expect(lum(c.horizon)).toBeGreaterThan(lum(c.sky));
  });
  it('always returns hex colours', () => {
    for (const land of [[0, 0, 0], [255, 255, 255], [120, 80, 200]] as [number, number, number][]) {
      const c = skyColorsFor(land);
      expect(c.sky).toMatch(/^#[0-9a-f]{6}$/);
      expect(c.horizon).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});
