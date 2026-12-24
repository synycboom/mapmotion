import type { FrameState, LngLat, MarkerTrack, Project, RouteTrack } from './types';
import { distanceMeters } from './geo';

/**
 * Travel extras drawn over the video: a running distance and travel-time
 * counter, and a place name that pops in as you arrive at each stop.
 *
 * Only the numbers and timing live here (pure, shared by the preview and the
 * exporter); drawing them is the app's job.
 */

/** Rough door-to-door speeds for legs the router didn't time, km/h. */
const SPEED_KMH: Record<string, number> = {
  air: 780,
  car: 70,
  moto: 60,
  train: 120,
  sea: 30,
  bike: 16,
  walk: 5,
  direct: 60,
  file: 50,
};

/** A leg's length: the router's figure, or measured along its path. */
export function legMeters(r: RouteTrack): number {
  if (r.distanceMeters && r.distanceMeters > 0) return r.distanceMeters;
  let m = 0;
  for (let i = 1; i < r.coordinates.length; i++) m += distanceMeters(r.coordinates[i - 1]!, r.coordinates[i]!);
  return m;
}

/** A leg's travel time: the router's figure, or estimated from its mode. */
export function legSeconds(r: RouteTrack): number {
  if (r.durationSeconds && r.durationSeconds > 0) return r.durationSeconds;
  const kmh = SPEED_KMH[r.mode ?? 'direct'] ?? 60;
  // A flight also spends time getting up and down.
  const extra = r.mode === 'air' ? 45 * 60 : 0;
  return (legMeters(r) / 1000 / kmh) * 3600 + extra;
}

export interface TripCounter {
  /** Travelled so far, along the drawn routes. */
  meters: number;
  /** Travel time so far, at the legs' real-world pace. */
  seconds: number;
  totalMeters: number;
  totalSeconds: number;
  /** The mode of the leg being travelled, or of the last one finished. */
  mode: string | null;
}

export function tripCounterAt(project: Project, frame: FrameState): TripCounter {
  let meters = 0;
  let seconds = 0;
  let totalMeters = 0;
  let totalSeconds = 0;
  let mode: string | null = null;
  for (const r of project.routes) {
    const m = legMeters(r);
    const s = legSeconds(r);
    const p = Math.min(1, Math.max(0, frame.routeProgress[r.id] ?? 0));
    meters += m * p;
    seconds += s * p;
    totalMeters += m;
    totalSeconds += s;
    if (p > 0) mode = r.mode ?? 'direct';
  }
  return { meters, seconds, totalMeters, totalSeconds, mode };
}

export interface PopLabel {
  id: string;
  text: string;
  coordinate: LngLat;
  /** 0–1.1–1: overshoots a little as it pops. */
  scale: number;
  opacity: number;
}

const POP_MS = 450;

/** Ease out with a small overshoot, so the label pops rather than slides. */
function backOut(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}
const FADE_MS = 350;

/**
 * Each stop's name pops in as the camera arrives and fades as it leaves for
 * the next stop. The last stop's name stays to the end.
 */
export function popLabelsAt(project: Project, tMs: number): PopLabel[] {
  const out: PopLabel[] = [];
  const markers: MarkerTrack[] = project.markers;
  const starts = project.routes.map((r) => r.startMs).sort((a, b) => a - b);
  for (const m of markers) {
    if (!m.label) continue;
    const local = (tMs - m.enterMs) / POP_MS;
    if (local <= 0) continue;
    const leave = starts.find((s) => s > m.enterMs + 1);
    let opacity = Math.min(1, local * 2);
    if (leave !== undefined) {
      const gone = (tMs - leave) / FADE_MS;
      if (gone >= 1) continue;
      if (gone > 0) opacity *= 1 - gone;
    }
    out.push({
      id: m.id,
      text: m.label,
      coordinate: m.coordinate,
      scale: local >= 1 ? 1 : backOut(local),
      opacity,
    });
  }
  return out;
}

/** "1,234 km" or "767 mi". */
export function formatDistance(meters: number, units: 'km' | 'mi'): string {
  const v = units === 'mi' ? meters / 1609.344 : meters / 1000;
  return `${Math.round(v).toLocaleString('en-US')} ${units}`;
}

/** "45 min", "3 h 10 min", "2 d 4 h". */
export function formatDuration(seconds: number): string {
  const min = Math.round(seconds / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h ${min % 60} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}
