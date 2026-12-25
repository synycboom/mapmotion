import { describe, expect, it } from 'vitest';
import { compileTrip, parseCoordinates, sceneAt } from '../src';

describe('parseCoordinates', () => {
  it('reads lat, lng pairs and map links', () => {
    expect(parseCoordinates('13.7563, 100.5018')).toEqual([100.5018, 13.7563]);
    expect(parseCoordinates('-33.86 151.21')).toEqual([151.21, -33.86]);
    expect(parseCoordinates('13.75N 100.5E')).toEqual([100.5, 13.75]);
    expect(parseCoordinates('40.7 N, 74.0 W')).toEqual([-74, 40.7]);
    expect(parseCoordinates('https://www.google.com/maps/place/X/@48.8584,2.2945,17z/data=!3d48.8584!4d2.2945')).toEqual([2.2945, 48.8584]);
    expect(parseCoordinates('https://maps.google.com/?q=35.6762,139.6503')).toEqual([139.6503, 35.6762]);
    expect(parseCoordinates('https://www.google.com/maps/@51.5072,-0.1276,12z')).toEqual([-0.1276, 51.5072]);
    expect(parseCoordinates('https://www.openstreetmap.org/#map=12/41.9028/12.4964')).toEqual([12.4964, 41.9028]);
    expect(parseCoordinates('https://www.openstreetmap.org/?mlat=52.52&mlon=13.405')).toEqual([13.405, 52.52]);
    expect(parseCoordinates('https://maps.apple.com/?ll=37.77,-122.42&q=SF')).toEqual([-122.42, 37.77]);
  });
  it('leaves place names and bad numbers alone', () => {
    expect(parseCoordinates('Paris')).toBeNull();
    expect(parseCoordinates('10 Downing')).toBeNull();
    expect(parseCoordinates('12 34')).toBeNull();
    expect(parseCoordinates('95.0, 10.0')).toBeNull();
  });
});

describe('waypoints', () => {
  const stops = [
    { name: 'A', coordinate: [0, 0] as [number, number] },
    { name: 'B', coordinate: [5, 1] as [number, number], via: true },
    { name: 'C', coordinate: [10, 0] as [number, number] },
  ];
  it('pass through with no pin and no pause', () => {
    const plain = compileTrip('t', stops.map(({ via, ...s }) => s));
    const viaP = compileTrip('t', stops);
    expect(viaP.markers.map((m) => m.label)).toEqual(['A', 'C']);
    expect(plain.markers).toHaveLength(3);
    expect(viaP.format.durationMs).toBeLessThan(plain.format.durationMs);
    // Arrival at B and departure from B are one keyframe: no hold.
    const times = viaP.camera.map((k) => k.tMs);
    expect(new Set(times).size).toBe(times.length);
    expect(viaP.routes).toHaveLength(2);
    expect(viaP.routes[1]!.startMs).toBe(viaP.routes[0]!.endMs);
    // The scene is finite all the way through.
    for (let t = 0; t <= viaP.format.durationMs; t += 100) {
      const f = sceneAt(viaP, t);
      expect(Number.isFinite(f.camera.zoom)).toBe(true);
    }
  });
  it('ignores via on the first and last stops', () => {
    const p = compileTrip('t', [{ ...stops[0]!, via: true }, stops[2]!].map((s) => ({ ...s, via: true })));
    expect(p.markers).toHaveLength(2);
  });
});

describe('leg looks', () => {
  it('a leg can carry any vehicle, an emoji, or none, and its own colour', () => {
    const p = compileTrip('t', [
      { name: 'A', coordinate: [0, 0], legVehicle: 'balloon', legColor: '#123456' },
      { name: 'B', coordinate: [5, 1], legVehicle: 'emoji:🚀' },
      { name: 'C', coordinate: [8, 2], legVehicle: 'none' },
      { name: 'D', coordinate: [10, 0] },
    ], { legModes: ['car', 'air', 'air'] });
    expect(p.routes[0]!.vehicle).toMatchObject({ icon: 'balloon', color: '#123456', upright: true });
    expect(p.routes[0]!.color).toBe('#123456');
    expect(p.routes[1]!.vehicle).toMatchObject({ icon: 'emoji:🚀', upright: true });
    expect(p.routes[2]!.vehicle).toBeUndefined();
  });
  it('bus is a road mode with its own vehicle', async () => {
    const { travelMode, needsRouting, modeToCode, codeToMode } = await import('../src');
    expect(needsRouting('bus')).toBe(true);
    expect(travelMode('bus').icon).toBe('bus');
    expect(codeToMode(modeToCode('bus'))).toBe('bus');
  });
});
