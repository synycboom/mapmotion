import { describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE, DEFAULT_CAMERA, decodeState, encodeState, type UrlState } from '../lib/urlState';

const base: UrlState = {
  stops: [
    { name: 'Bangkok', coordinate: [100.5, 13.75] },
    { name: 'Tokyo', coordinate: [139.69, 35.69] },
  ],
  appearance: DEFAULT_APPEARANCE,
  camera: DEFAULT_CAMERA,
  legModes: ['air'],
  format: '16x9',
  styleId: 'liberty',
  speed: 1,
  res: 1,
} as unknown as UrlState;

const roundTrip = (s: UrlState) => decodeState(`?${encodeState(s)}`, base);

describe('the editor link', () => {
  it('keeps an orbit turned off after a reload', () => {
    expect(roundTrip({ ...base, camera: { ...DEFAULT_CAMERA, orbit: 0 } }).camera.orbit).toBe(0);
  });
  it('keeps the default and other orbits', () => {
    expect(roundTrip(base).camera.orbit).toBe(DEFAULT_CAMERA.orbit);
    expect(roundTrip({ ...base, camera: { ...DEFAULT_CAMERA, orbit: -30 } }).camera.orbit).toBe(-30);
    expect(encodeState(base)).not.toContain('orb=');
  });
});
