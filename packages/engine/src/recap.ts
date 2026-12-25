/**
 * Year recap: which countries the trip passes through and when, and the
 * totals for the closing card. Country geometry lives in the app, so the
 * lookup is passed in; everything here stays pure and deterministic.
 */
import { ease } from './easing';
import { cumulativeDistances, distanceMeters } from './geo';
import type { LngLat, Project } from './types';

/** The UN's 193 members plus its two observer states. */
export const WORLD_COUNTRIES = 195;

export interface CountryVisit {
  /** ISO alpha-3 code, as the lookup returns it. */
  code: string;
  /** When the route first reaches it. */
  tMs: number;
}

/** Time at which a route's draw-on progress first reaches `p` (bisection). */
function timeForProgress(start: number, end: number, easing: Parameters<typeof ease>[0], p: number): number {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (ease(easing ?? 'easeInOutSine', mid) < p) lo = mid;
    else hi = mid;
  }
  return start + hi * (end - start);
}

/**
 * Every country the trip touches, in the order it gets there. Each route is
 * sampled roughly every `stepKm` along its drawn line; the first stop counts
 * from the start of the video.
 */
export function countryVisits(
  project: Project,
  lookup: (ll: LngLat) => string | null,
  stepKm = 25,
): CountryVisit[] {
  const seen = new Map<string, number>();
  const note = (code: string | null, t: number) => {
    if (!code) return;
    const prev = seen.get(code);
    if (prev === undefined || t < prev) seen.set(code, t);
  };
  const first = project.markers[0];
  if (first) note(lookup(first.coordinate), 0);
  for (const r of project.routes) {
    if (r.coordinates.length < 2) continue;
    // Flying over a country isn't visiting it: a flight counts where it
    // lands, not what it crosses.
    if (r.mode === 'air') {
      note(lookup(r.coordinates[r.coordinates.length - 1]!), r.endMs);
      continue;
    }
    const cum = cumulativeDistances(r.coordinates);
    const total = cum[cum.length - 1]!;
    if (total <= 0) continue;
    let nextAt = 0;
    for (let i = 0; i < r.coordinates.length; i++) {
      const at = cum[i]!;
      // Sample the segment leading here at the step size, so a long straight
      // flight still notices the country it crosses.
      if (i > 0) {
        const a = r.coordinates[i - 1]!;
        const b = r.coordinates[i]!;
        const seg = at - cum[i - 1]!;
        while (nextAt < at && seg > 0) {
          const f = (nextAt - cum[i - 1]!) / seg;
          const ll: LngLat = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
          note(lookup(ll), timeForProgress(r.startMs, r.endMs, r.easing, nextAt / total));
          nextAt += stepKm * 1000;
        }
      }
      note(lookup(r.coordinates[i]!), timeForProgress(r.startMs, r.endMs, r.easing, at / total));
    }
  }
  return [...seen.entries()].map(([code, tMs]) => ({ code, tMs })).sort((a, b) => a.tMs - b.tMs);
}

/** Countries reached by time t, in order. */
export function countriesAt(visits: readonly CountryVisit[], tMs: number): string[] {
  return visits.filter((v) => v.tMs <= tMs).map((v) => v.code);
}

export interface RecapTotals {
  meters: number;
  countries: number;
  /** 0–100, share of the world's 195 countries. */
  worldShare: number;
  flights: number;
  places: number;
}

export interface RecapOverrides {
  km?: number | null;
  countries?: number | null;
  flights?: number | null;
  places?: number | null;
}

/** Totals for the closing card, with the user's own numbers where given. */
export function recapTotals(
  project: Project,
  visits: readonly CountryVisit[],
  overrides: RecapOverrides = {},
): RecapTotals {
  let meters = 0;
  for (const r of project.routes) {
    if (r.distanceMeters && r.distanceMeters > 0) meters += r.distanceMeters;
    else for (let i = 1; i < r.coordinates.length; i++) meters += distanceMeters(r.coordinates[i - 1]!, r.coordinates[i]!);
  }
  const ok = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  if (ok(overrides.km)) meters = overrides.km * 1000;
  const countries = ok(overrides.countries) ? Math.round(overrides.countries) : visits.length;
  return {
    meters,
    countries,
    worldShare: Math.min(100, (countries / WORLD_COUNTRIES) * 100),
    flights: ok(overrides.flights) ? Math.round(overrides.flights) : project.routes.filter((r) => r.mode === 'air').length,
    places: ok(overrides.places) ? Math.round(overrides.places) : project.markers.length,
  };
}

/** ISO alpha-2 code to its flag emoji ("TH" → 🇹🇭). */
export function flagEmoji(a2: string): string {
  if (!/^[A-Za-z]{2}$/.test(a2)) return '';
  return String.fromCodePoint(...[...a2.toUpperCase()].map((c) => 127397 + c.charCodeAt(0)));
}
