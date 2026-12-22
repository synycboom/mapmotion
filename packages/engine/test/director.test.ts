import { describe, expect, it } from 'vitest';
import {
  DIRECTOR_LIMITS,
  DIRECTOR_MODES,
  checkLook,
  checkTitles,
  checkTripPlan,
} from '../src/index';

const OPTS = {
  styleIds: ['liberty', 'paper'],
  formats: ['16x9', '9x16', '1x1'],
  zoomPresets: ['auto', 'city'],
  bearingModes: ['fixed', 'travel'],
};

const stop = (name: string, lng: number, lat: number) => ({ name, lng, lat });

describe('checkTripPlan', () => {
  it('accepts a trip, trims names, rounds coordinates and defaults legs to air', () => {
    const r = checkTripPlan({
      stops: [stop('  Bolzano  ', 11.354812, 46.49836), stop('Cortina', 12.1357, 46.5405)],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.stops).toEqual([
      { name: 'Bolzano', coordinate: [11.3548, 46.4984] },
      { name: 'Cortina', coordinate: [12.1357, 46.5405] },
    ]);
    expect(r.legModes).toEqual(['air']);
  });

  it('keeps the leg modes it is given, in order', () => {
    const r = checkTripPlan({
      stops: [stop('A', 0, 0), stop('B', 1, 1), stop('C', 2, 2)],
      legModes: ['car', 'train'],
    });
    expect(r.ok && r.legModes).toEqual(['car', 'train']);
  });

  it('accepts exactly the stop limits and refuses one past them', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => stop(`S${i}`, i, i));
    expect(checkTripPlan({ stops: many(DIRECTOR_LIMITS.minStops) }).ok).toBe(true);
    expect(checkTripPlan({ stops: many(DIRECTOR_LIMITS.maxStops) }).ok).toBe(true);
    expect(checkTripPlan({ stops: many(1) })).toMatchObject({ ok: false, field: 'stops' });
    expect(checkTripPlan({ stops: many(DIRECTOR_LIMITS.maxStops + 1) })).toMatchObject({
      ok: false,
      field: 'stops',
    });
  });

  it('accepts coordinates at the edges of the map and refuses past them', () => {
    expect(checkTripPlan({ stops: [stop('W', -180, -85), stop('E', 180, 85)] }).ok).toBe(true);
    expect(checkTripPlan({ stops: [stop('A', 181, 0), stop('B', 0, 0)] })).toMatchObject({
      ok: false,
      field: 'stops[0].lng',
    });
    expect(checkTripPlan({ stops: [stop('A', 0, 0), stop('B', 0, -85.01)] })).toMatchObject({
      ok: false,
      field: 'stops[1].lat',
    });
    expect(
      checkTripPlan({ stops: [stop('A', Number.NaN, 0), stop('B', 0, 0)] }),
    ).toMatchObject({ ok: false, field: 'stops[0].lng' });
  });

  it('refuses a missing or overlong name', () => {
    expect(checkTripPlan({ stops: [stop('   ', 0, 0), stop('B', 1, 1)] })).toMatchObject({
      ok: false,
      field: 'stops[0].name',
    });
    const long = 'x'.repeat(DIRECTOR_LIMITS.maxStopName + 1);
    expect(checkTripPlan({ stops: [stop('A', 0, 0), stop(long, 1, 1)] })).toMatchObject({
      ok: false,
      field: 'stops[1].name',
    });
    const exact = 'x'.repeat(DIRECTOR_LIMITS.maxStopName);
    expect(checkTripPlan({ stops: [stop('A', 0, 0), stop(exact, 1, 1)] }).ok).toBe(true);
  });

  it('refuses two stops in a row at the same place', () => {
    const r = checkTripPlan({ stops: [stop('A', 1, 1), stop('A again', 1, 1)] });
    expect(r).toMatchObject({ ok: false, field: 'stops[1]' });
  });

  it('refuses unknown modes, the file mode, and too many modes', () => {
    expect(
      checkTripPlan({ stops: [stop('A', 0, 0), stop('B', 1, 1)], legModes: ['rocket'] }),
    ).toMatchObject({ ok: false, field: 'legModes[0]' });
    expect(
      checkTripPlan({ stops: [stop('A', 0, 0), stop('B', 1, 1)], legModes: ['file'] }),
    ).toMatchObject({ ok: false, field: 'legModes[0]' });
    expect(
      checkTripPlan({ stops: [stop('A', 0, 0), stop('B', 1, 1)], legModes: ['air', 'car'] }),
    ).toMatchObject({ ok: false, field: 'legModes' });
    expect(DIRECTOR_MODES).not.toContain('file');
  });
});

describe('checkLook', () => {
  it('returns only the fields given', () => {
    expect(checkLook({ styleId: 'paper', speed: 1.5 }, OPTS)).toEqual({
      ok: true,
      patch: { styleId: 'paper', speed: 1.5 },
    });
  });

  it('rounds orbit and pitch to whole degrees', () => {
    expect(checkLook({ orbit: -12.6, pitch: 30.4 }, OPTS)).toEqual({
      ok: true,
      patch: { orbit: -13, pitch: 30 },
    });
  });

  it('accepts every limit exactly and refuses just past it', () => {
    const L = DIRECTOR_LIMITS;
    expect(checkLook({ speed: L.minSpeed, arc: L.maxArc, orbit: -L.maxOrbit, pitch: L.maxPitch }, OPTS).ok).toBe(true);
    expect(checkLook({ speed: L.maxSpeed, arc: L.minArc, orbit: L.maxOrbit, pitch: 0 }, OPTS).ok).toBe(true);
    expect(checkLook({ speed: L.maxSpeed + 0.01 }, OPTS)).toMatchObject({ ok: false, field: 'speed' });
    expect(checkLook({ arc: L.minArc - 0.01 }, OPTS)).toMatchObject({ ok: false, field: 'arc' });
    expect(checkLook({ orbit: L.maxOrbit + 1 }, OPTS)).toMatchObject({ ok: false, field: 'orbit' });
    expect(checkLook({ pitch: -1 }, OPTS)).toMatchObject({ ok: false, field: 'pitch' });
  });

  it('refuses ids outside the options', () => {
    expect(checkLook({ styleId: 'neon' }, OPTS)).toMatchObject({ ok: false, field: 'styleId' });
    expect(checkLook({ format: '4x3' }, OPTS)).toMatchObject({ ok: false, field: 'format' });
    expect(checkLook({ zoomPreset: 'galaxy' }, OPTS)).toMatchObject({ ok: false, field: 'zoomPreset' });
    expect(checkLook({ bearingMode: 'spin' }, OPTS)).toMatchObject({ ok: false, field: 'bearingMode' });
  });

  it('refuses an empty change', () => {
    expect(checkLook({}, OPTS)).toMatchObject({ ok: false });
  });
});

describe('checkTitles', () => {
  it('cleans whitespace and lets an empty string clear a line', () => {
    expect(checkTitles({ title: '  Dolomites   2026 ', subtitle: '' })).toEqual({
      ok: true,
      patch: { title: 'Dolomites 2026', subtitle: '' },
    });
  });

  it('accepts text at the limits and refuses one character more', () => {
    const L = DIRECTOR_LIMITS;
    expect(checkTitles({ title: 'x'.repeat(L.maxTitle), subtitle: 'y'.repeat(L.maxSubtitle) }).ok).toBe(true);
    expect(checkTitles({ title: 'x'.repeat(L.maxTitle + 1) })).toMatchObject({ ok: false, field: 'title' });
    expect(checkTitles({ subtitle: 'y'.repeat(L.maxSubtitle + 1) })).toMatchObject({ ok: false, field: 'subtitle' });
  });

  it('takes the outro switch on its own', () => {
    expect(checkTitles({ outro: true })).toEqual({ ok: true, patch: { outro: true } });
    expect(checkTitles({})).toMatchObject({ ok: false });
  });
});
