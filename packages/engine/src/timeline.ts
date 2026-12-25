/**
 * Google Timeline exports → trips.
 *
 * Three shapes are in the wild, and all three are read here:
 *  - Takeout "Semantic Location History" month files: { timelineObjects: [
 *    { placeVisit }, { activitySegment } ] } with E7 coordinates.
 *  - The on-device export from Android (Timeline.json): { semanticSegments:
 *    [ { visit | activity | timelinePath } ] } with "13.75°, 100.5°" strings.
 *  - The iOS export: a top-level array of { visit | activity } with
 *    "geo:13.75,100.5" strings.
 * Everything is parsed in the browser; nothing here touches the network.
 */
import { distanceMeters } from './geo';
import type { TravelMode } from './travel';
import type { LngLat } from './types';

export interface TimelineVisit {
  kind: 'visit';
  coordinate: LngLat;
  startMs: number;
  endMs: number;
  name?: string;
}
export interface TimelineMove {
  kind: 'move';
  from: LngLat;
  to: LngLat;
  startMs: number;
  endMs: number;
  mode: TravelMode;
  meters?: number;
}
export type TimelineSegment = TimelineVisit | TimelineMove;

const E7 = (v: unknown) => (typeof v === 'number' ? v / 1e7 : NaN);

/** "13.7563°, 100.5018°" or "geo:13.7563,100.5018" → [lng, lat]. */
export function parseLatLngString(v: unknown): LngLat | null {
  if (typeof v !== 'string') return null;
  const m = v.replace(/^geo:/, '').match(/(-?\d+(?:\.\d+)?)°?\s*,\s*(-?\d+(?:\.\d+)?)°?/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lng, lat] : null;
}

/** Google's activity types (both spellings) to our travel modes. */
export function activityMode(type: unknown): TravelMode {
  const t = String(type ?? '').toUpperCase().replace(/\s+/g, '_');
  if (/FLY|PLANE|AIR/.test(t)) return 'air';
  if (/TRAIN|SUBWAY|TRAM|RAIL|METRO/.test(t)) return 'train';
  if (/BUS|COACH/.test(t)) return 'bus';
  if (/FERRY|BOAT|SAIL|SHIP|KAYAK/.test(t)) return 'sea';
  if (/MOTOR/.test(t)) return 'moto';
  if (/CYCL|BIKE|BICYCL/.test(t)) return 'bike';
  if (/WALK|RUN|HIK|FOOT/.test(t)) return 'walk';
  if (/VEHICLE|CAR|DRIV|TAXI/.test(t)) return 'car';
  return 'car';
}

const time = (v: unknown): number => {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    const n = /^\d+$/.test(v) ? Number(v) : Date.parse(v);
    return Number.isFinite(n) ? n : NaN;
  }
  return NaN;
};

function fromTakeout(objs: unknown[]): TimelineSegment[] {
  const out: TimelineSegment[] = [];
  for (const o of objs as Record<string, any>[]) {
    if (o?.placeVisit) {
      const v = o.placeVisit;
      const c: LngLat = [E7(v.location?.longitudeE7), E7(v.location?.latitudeE7)];
      const startMs = time(v.duration?.startTimestamp ?? v.duration?.startTimestampMs);
      const endMs = time(v.duration?.endTimestamp ?? v.duration?.endTimestampMs);
      if (Number.isFinite(c[0]) && Number.isFinite(c[1]) && Number.isFinite(startMs)) {
        out.push({ kind: 'visit', coordinate: c, startMs, endMs: Number.isFinite(endMs) ? endMs : startMs, ...(v.location?.name ? { name: String(v.location.name) } : {}) });
      }
    } else if (o?.activitySegment) {
      const a = o.activitySegment;
      const from: LngLat = [E7(a.startLocation?.longitudeE7), E7(a.startLocation?.latitudeE7)];
      const to: LngLat = [E7(a.endLocation?.longitudeE7), E7(a.endLocation?.latitudeE7)];
      const startMs = time(a.duration?.startTimestamp ?? a.duration?.startTimestampMs);
      const endMs = time(a.duration?.endTimestamp ?? a.duration?.endTimestampMs);
      if ([...from, ...to].every(Number.isFinite) && Number.isFinite(startMs)) {
        out.push({ kind: 'move', from, to, startMs, endMs: Number.isFinite(endMs) ? endMs : startMs, mode: activityMode(a.activityType), ...(typeof a.distance === 'number' ? { meters: a.distance } : {}) });
      }
    }
  }
  return out;
}

function fromSemantic(segs: unknown[]): TimelineSegment[] {
  const out: TimelineSegment[] = [];
  for (const s of segs as Record<string, any>[]) {
    const startMs = time(s?.startTime);
    const endMs = time(s?.endTime);
    if (!Number.isFinite(startMs)) continue;
    if (s.visit) {
      const c = parseLatLngString(s.visit.topCandidate?.placeLocation?.latLng ?? s.visit.topCandidate?.placeLocation);
      if (c) out.push({ kind: 'visit', coordinate: c, startMs, endMs: Number.isFinite(endMs) ? endMs : startMs });
    } else if (s.activity) {
      const from = parseLatLngString(s.activity.start?.latLng ?? s.activity.start);
      const to = parseLatLngString(s.activity.end?.latLng ?? s.activity.end);
      if (from && to) {
        const meters = Number(s.activity.distanceMeters);
        out.push({ kind: 'move', from, to, startMs, endMs: Number.isFinite(endMs) ? endMs : startMs, mode: activityMode(s.activity.topCandidate?.type), ...(Number.isFinite(meters) ? { meters } : {}) });
      }
    }
  }
  return out;
}

/**
 * Read any of the export shapes. Several month files can be passed at once
 * (Takeout writes one per month); the result is sorted by time. Throws with a
 * plain message when nothing in the file looks like a Timeline.
 */
export function parseTimeline(files: readonly unknown[]): TimelineSegment[] {
  const out: TimelineSegment[] = [];
  for (const json of files) {
    if (Array.isArray(json)) out.push(...fromSemantic(json));
    else if (json && typeof json === 'object') {
      const o = json as Record<string, unknown>;
      if (Array.isArray(o.timelineObjects)) out.push(...fromTakeout(o.timelineObjects));
      if (Array.isArray(o.semanticSegments)) out.push(...fromSemantic(o.semanticSegments));
    }
  }
  if (!out.length) throw new Error("This doesn't look like a Google Timeline export: no visits or trips were found in it.");
  return out.sort((a, b) => a.startMs - b.startMs);
}

export interface TimelineStop {
  coordinate: LngLat;
  name?: string;
  arriveMs: number;
  leaveMs: number;
}
export interface TimelineTrip {
  /** First and last day, for the picker. */
  startMs: number;
  endMs: number;
  stops: TimelineStop[];
  /** Mode of the leg leaving stops[i]. */
  legModes: TravelMode[];
  meters: number;
}

export interface TripOptions2 {
  /** Only this calendar year (UTC). */
  year?: number;
  /** Visits closer than this to the previous stop merge into it. */
  mergeKm?: number;
  /** Most stops to keep; the closest-together are dropped first. */
  maxStops?: number;
  /** Leave these modes out (their places still count as visits). */
  skipModes?: readonly TravelMode[];
}

export function timelineYears(segs: readonly TimelineSegment[]): number[] {
  return [...new Set(segs.map((s) => new Date(s.startMs).getUTCFullYear()))].sort();
}

/** Where the person spends most of their nights: the most-visited spot. */
export function homeOf(segs: readonly TimelineSegment[]): LngLat | null {
  const cells = new Map<string, { c: LngLat; ms: number }>();
  for (const s of segs) {
    if (s.kind !== 'visit') continue;
    const key = `${Math.round(s.coordinate[0] * 5)},${Math.round(s.coordinate[1] * 5)}`;
    const cell = cells.get(key) ?? { c: s.coordinate, ms: 0 };
    cell.ms += Math.max(0, s.endMs - s.startMs);
    cells.set(key, cell);
  }
  let best: { c: LngLat; ms: number } | null = null;
  for (const v of cells.values()) if (!best || v.ms > best.ms) best = v;
  return best?.c ?? null;
}

/** The whole period as one trip: every place, in order. */
export function timelineAsOneTrip(segs: readonly TimelineSegment[], opts: TripOptions2 = {}): TimelineTrip | null {
  const mergeKm = opts.mergeKm ?? 30;
  const maxStops = Math.max(2, opts.maxStops ?? 40);
  const inYear = segs.filter((s) => opts.year === undefined || new Date(s.startMs).getUTCFullYear() === opts.year);
  const stops: TimelineStop[] = [];
  const modes: TravelMode[] = [];
  let pendingMode: TravelMode | null = null;
  let skipped = false;
  const push = (c: LngLat, t0: number, t1: number, name?: string) => {
    const last = stops[stops.length - 1];
    if (last && distanceMeters(last.coordinate, c) < mergeKm * 1000) {
      last.leaveMs = Math.max(last.leaveMs, t1);
      if (!last.name && name) last.name = name;
      return;
    }
    // No recorded activity between two places: a long gap was most likely a
    // flight, a short one a drive. A leg whose transport was left out is a
    // plain line.
    if (last) {
      modes.push(pendingMode ?? (skipped ? 'direct' : distanceMeters(last.coordinate, c) > 400_000 ? 'air' : 'car'));
    }
    pendingMode = null;
    skipped = false;
    stops.push({ coordinate: c, arriveMs: t0, leaveMs: t1, ...(name ? { name } : {}) });
  };
  for (const s of inYear) {
    if (s.kind === 'visit') push(s.coordinate, s.startMs, s.endMs, s.name);
    else {
      if (opts.skipModes?.includes(s.mode)) {
        skipped = true;
        continue;
      }
      // The mode that covers the most ground between two stops wins.
      if (!pendingMode || s.mode === 'air' || (pendingMode !== 'air' && (s.meters ?? 0) > 50_000)) pendingMode = s.mode;
      if (!stops.length) push(s.from, s.startMs, s.startMs);
      push(s.to, s.endMs, s.endMs);
    }
  }
  if (stops.length < 2) return null;
  // Too many places: drop the stop whose removal shortens the trip least,
  // until it fits. Keeps the far-flung places that make the map.
  while (stops.length > maxStops) {
    let worst = 1;
    let cost = Infinity;
    for (let i = 1; i < stops.length - 1; i++) {
      const a = stops[i - 1]!.coordinate, b = stops[i]!.coordinate, c = stops[i + 1]!.coordinate;
      const d = distanceMeters(a, b) + distanceMeters(b, c) - distanceMeters(a, c);
      if (d < cost) {
        cost = d;
        worst = i;
      }
    }
    stops.splice(worst, 1);
    // Keep the faster mode of the two legs that merge.
    const m = [modes[worst - 1]!, modes[worst]!];
    modes.splice(worst - 1, 2, m.includes('air') ? 'air' : m[0]!);
  }
  let meters = 0;
  for (let i = 1; i < stops.length; i++) meters += distanceMeters(stops[i - 1]!.coordinate, stops[i]!.coordinate);
  return { startMs: stops[0]!.arriveMs, endMs: stops[stops.length - 1]!.leaveMs, stops, legModes: modes, meters };
}

/**
 * Separate trips: each run of places at least `awayKm` from home, with home
 * as its first and last stop. Short hops (under `minKm` in all) are left out.
 */
export function timelineTrips(segs: readonly TimelineSegment[], opts: TripOptions2 & { awayKm?: number; minKm?: number } = {}): TimelineTrip[] {
  const home = homeOf(segs);
  const all = timelineAsOneTrip(segs, { ...opts, maxStops: 100000 });
  if (!home || !all) return [];
  const awayKm = opts.awayKm ?? 100;
  const away = (c: LngLat) => distanceMeters(home, c) >= awayKm * 1000;
  const trips: TimelineTrip[] = [];
  let i = 0;
  while (i < all.stops.length) {
    if (!away(all.stops[i]!.coordinate)) {
      i++;
      continue;
    }
    const startIdx = Math.max(0, i - 1);
    let j = i;
    while (j < all.stops.length && away(all.stops[j]!.coordinate)) j++;
    const endIdx = Math.min(all.stops.length - 1, j);
    const stops = all.stops.slice(startIdx, endIdx + 1).map((s) => ({ ...s }));
    const legModes = all.legModes.slice(startIdx, endIdx);
    if (stops.length >= 2) {
      let meters = 0;
      for (let k = 1; k < stops.length; k++) meters += distanceMeters(stops[k - 1]!.coordinate, stops[k]!.coordinate);
      if (meters >= (opts.minKm ?? 150) * 1000) {
        trips.push({ startMs: stops[0]!.leaveMs, endMs: stops[stops.length - 1]!.arriveMs, stops, legModes, meters });
      }
    }
    i = j;
  }
  const maxStops = opts.maxStops ?? 40;
  return trips.map((t) => (t.stops.length > maxStops ? { ...t, stops: t.stops.slice(0, maxStops), legModes: t.legModes.slice(0, maxStops - 1) } : t));
}

// ---------------------------------------------------------------------------
// Days by country, for stay calculators and the Timeline analyzer
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000;
const isoOf = (ms: number) => new Date(Math.floor(ms / DAY_MS) * DAY_MS).toISOString().slice(0, 10);

/**
 * Which countries each calendar day (UTC) was spent in, from the visits
 * (a visit spanning several days counts for each of them). Days with no
 * visit are left out.
 */
export function countryDays(segs: readonly TimelineSegment[], lookup: (ll: LngLat) => string | null): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const s of segs) {
    if (s.kind !== 'visit') continue;
    const c = lookup(s.coordinate);
    if (!c) continue;
    const first = Math.floor(s.startMs / DAY_MS);
    const last = Math.floor(Math.max(s.startMs, s.endMs - 1) / DAY_MS);
    for (let d = first; d <= Math.min(last, first + 400); d++) {
      const key = isoOf(d * DAY_MS);
      const set = out.get(key) ?? new Set<string>();
      set.add(c);
      out.set(key, set);
    }
  }
  return out;
}

/** Runs of consecutive days spent in any of `area`, as stays. */
export function staysIn(days: Map<string, Set<string>>, area: readonly string[]): { entry: string; exit: string }[] {
  const inArea = [...days.entries()].filter(([, cs]) => [...cs].some((c) => area.includes(c))).map(([d]) => Math.round(Date.parse(d) / DAY_MS)).sort((a, b) => a - b);
  const stays: { entry: string; exit: string }[] = [];
  let start: number | null = null;
  let prev = -Infinity;
  for (const d of inArea) {
    if (start === null) start = d;
    else if (d > prev + 1) {
      stays.push({ entry: isoOf(start * DAY_MS), exit: isoOf(prev * DAY_MS) });
      start = d;
    }
    prev = d;
  }
  if (start !== null) stays.push({ entry: isoOf(start * DAY_MS), exit: isoOf(prev * DAY_MS) });
  return stays;
}

export interface YearSummary {
  year: number;
  /** Days with at least one visit outside the home country. */
  daysAbroad: number;
  /** Times the country of consecutive visits changed. */
  borderCrossings: number;
  /** Countries visited that year, in order of first visit. */
  countries: string[];
}

/** Per-year days abroad, border crossings and countries. Home may be null ("just map my travels"). */
export function timelineYearSummaries(segs: readonly TimelineSegment[], lookup: (ll: LngLat) => string | null, home: string | null): YearSummary[] {
  const by = new Map<number, YearSummary>();
  const get = (y: number) => {
    let s = by.get(y);
    if (!s) by.set(y, (s = { year: y, daysAbroad: 0, borderCrossings: 0, countries: [] }));
    return s;
  };
  let last: string | null = null;
  for (const s of segs) {
    if (s.kind !== 'visit') continue;
    const c = lookup(s.coordinate);
    if (!c) continue;
    const y = get(new Date(s.startMs).getUTCFullYear());
    if (!y.countries.includes(c)) y.countries.push(c);
    if (last && c !== last) y.borderCrossings++;
    last = c;
  }
  for (const [day, cs] of countryDays(segs, lookup)) {
    if (home && [...cs].every((c) => c === home)) continue;
    if (!home) continue;
    get(Number(day.slice(0, 4))).daysAbroad++;
  }
  return [...by.values()].sort((a, b) => a.year - b.year);
}
