import { describe, expect, it } from 'vitest';
import { parseTimeline, timelineAsOneTrip, timelineTrips, timelineYears, parseLatLngString, activityMode } from '../src';

const e7 = (lat: number, lng: number) => ({ latitudeE7: Math.round(lat * 1e7), longitudeE7: Math.round(lng * 1e7) });
const BKK = [13.7563, 100.5018] as const, CNX = [18.7883, 98.9853] as const, HKT = [7.8804, 98.3923] as const, TYO = [35.6762, 139.6503] as const;
const day = (d: number, h = 0) => Date.UTC(2025, 0, d, h);

const takeout = {
  timelineObjects: [
    { placeVisit: { location: { ...e7(...BKK), name: 'Home' }, duration: { startTimestamp: new Date(day(1)).toISOString(), endTimestamp: new Date(day(5)).toISOString() } } },
    { activitySegment: { startLocation: e7(...BKK), endLocation: e7(...CNX), activityType: 'FLYING', distance: 590000, duration: { startTimestamp: new Date(day(5, 2)).toISOString(), endTimestamp: new Date(day(5, 4)).toISOString() } } },
    { placeVisit: { location: { ...e7(...CNX), name: 'Old City' }, duration: { startTimestamp: new Date(day(5, 5)).toISOString(), endTimestamp: new Date(day(8)).toISOString() } } },
    { activitySegment: { startLocation: e7(...CNX), endLocation: e7(...BKK), activityType: 'IN_TRAIN', distance: 600000, duration: { startTimestamp: new Date(day(8, 1)).toISOString(), endTimestamp: new Date(day(8, 12)).toISOString() } } },
    { placeVisit: { location: e7(...BKK), duration: { startTimestamp: new Date(day(8, 13)).toISOString(), endTimestamp: new Date(day(20)).toISOString() } } },
  ],
};
const android = {
  semanticSegments: [
    { startTime: '2025-03-01T00:00:00.000+07:00', endTime: '2025-03-03T00:00:00.000+07:00', visit: { topCandidate: { placeLocation: { latLng: `${BKK[0]}°, ${BKK[1]}°` } } } },
    { startTime: '2025-03-03T08:00:00.000+07:00', endTime: '2025-03-03T09:30:00.000+07:00', activity: { start: { latLng: `${BKK[0]}°, ${BKK[1]}°` }, end: { latLng: `${HKT[0]}°, ${HKT[1]}°` }, distanceMeters: 690000, topCandidate: { type: 'FLYING' } } },
    { startTime: '2025-03-03T10:00:00.000+07:00', endTime: '2025-03-06T10:00:00.000+07:00', visit: { topCandidate: { placeLocation: { latLng: `${HKT[0]}°, ${HKT[1]}°` } } } },
    { startTime: '2025-03-06T11:00:00.000+07:00', endTime: '2025-03-06T12:00:00.000+07:00', timelinePath: [{ point: '7.9°, 98.4°' }] },
  ],
};
const ios = [
  { startTime: '2024-07-01T09:00:00+09:00', endTime: '2024-07-02T09:00:00+09:00', visit: { topCandidate: { placeLocation: `geo:${TYO[0]},${TYO[1]}` } } },
  { startTime: '2024-07-02T10:00:00+09:00', endTime: '2024-07-02T18:00:00+09:00', activity: { start: `geo:${TYO[0]},${TYO[1]}`, end: 'geo:34.6937,135.5023', topCandidate: { type: 'in train' } } },
  { startTime: '2024-07-02T19:00:00+09:00', endTime: '2024-07-04T19:00:00+09:00', visit: { topCandidate: { placeLocation: 'geo:34.6937,135.5023' } } },
];

describe('timeline import', () => {
  it('reads all three export shapes', () => {
    expect(parseTimeline([takeout]).length).toBe(5);
    expect(parseTimeline([android]).length).toBe(3);
    expect(parseTimeline([ios]).length).toBe(3);
    expect(timelineYears(parseTimeline([takeout, android, ios]))).toEqual([2024, 2025]);
    expect(() => parseTimeline([{ hello: 1 }])).toThrow(/Timeline/);
  });
  it('helpers', () => {
    expect(parseLatLngString('13.75°, 100.5°')).toEqual([100.5, 13.75]);
    expect(parseLatLngString('geo:-33.8,151.2')).toEqual([151.2, -33.8]);
    expect(activityMode('IN_PASSENGER_VEHICLE')).toBe('car');
    expect(activityMode('in bus')).toBe('bus');
    expect(activityMode('FLYING')).toBe('air');
    expect(activityMode('IN_FERRY')).toBe('sea');
  });
  it('one trip for a year, with modes, merging repeat visits', () => {
    const segs = parseTimeline([takeout, android, ios]);
    const t = timelineAsOneTrip(segs, { year: 2025 })!;
    expect(t.stops.map((s) => s.name ?? '')).toEqual(['Home', 'Old City', '', '']);
    expect(t.legModes).toEqual(['air', 'train', 'air']);
    expect(t.meters).toBeGreaterThan(1_500_000);
    const onlyGround = timelineAsOneTrip(segs, { year: 2025, skipModes: ['air'] })!;
    expect(onlyGround.legModes).not.toContain('air');
  });
  it('separate trips away from home', () => {
    const trips = timelineTrips(parseTimeline([takeout, android]));
    expect(trips.length).toBe(2);
    expect(trips[0]!.stops.length).toBe(3);
    expect(trips[0]!.legModes).toEqual(['air', 'train']);
  });
  it('caps the number of stops, keeping the far places', () => {
    const many = { timelineObjects: Array.from({ length: 60 }, (_, i) => ({ placeVisit: { location: e7(10 + (i % 2) * 0.6 + i * 0.001, 100 + i * 0.5), duration: { startTimestamp: new Date(day(1 + i)).toISOString(), endTimestamp: new Date(day(1 + i, 6)).toISOString() } } })) };
    const t = timelineAsOneTrip(parseTimeline([many]), { maxStops: 12 })!;
    expect(t.stops.length).toBe(12);
    expect(t.legModes.length).toBe(11);
  });
});

describe('days by country', async () => {
  const { countryDays, staysIn, timelineYearSummaries } = await import('../src');
  // West of lng 100 is AAA, east is BBB.
  const lookup = ([lng]: [number, number]) => (lng < 100 ? 'AAA' : 'BBB');
  const segs = parseTimeline([{
    timelineObjects: [
      { placeVisit: { location: e7(10, 99), duration: { startTimestamp: '2025-01-01T08:00:00Z', endTimestamp: '2025-01-03T08:00:00Z' } } },
      { placeVisit: { location: e7(10, 101), duration: { startTimestamp: '2025-01-03T12:00:00Z', endTimestamp: '2025-01-06T08:00:00Z' } } },
      { placeVisit: { location: e7(10, 99), duration: { startTimestamp: '2025-01-06T12:00:00Z', endTimestamp: '2025-01-20T08:00:00Z' } } },
    ],
  }]);
  it('days and stays', () => {
    const days = countryDays(segs, lookup);
    expect([...days.get('2025-01-03')!].sort()).toEqual(['AAA', 'BBB']);
    expect(staysIn(days, ['BBB'])).toEqual([{ entry: '2025-01-03', exit: '2025-01-06' }]);
  });
  it('year summary', () => {
    const [y] = timelineYearSummaries(segs, lookup, 'AAA');
    expect(y!.year).toBe(2025);
    expect(y!.countries).toEqual(['AAA', 'BBB']);
    expect(y!.borderCrossings).toBe(2);
    // Jan 3 to Jan 6: travel days count as days abroad, as border rules count them.
    expect(y!.daysAbroad).toBe(4);
  });
});
