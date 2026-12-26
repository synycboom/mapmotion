import { NextResponse } from 'next/server';
import { simplifyLine, type LngLat } from '@mapmotion/engine';

/**
 * Road and rail routing for routed legs.
 *
 * Proxied rather than called from the browser so the upstream can be swapped
 * (or given a key) without touching the client, and so responses can be
 * cached at the edge.
 *
 * Contract: this endpoint NEVER fails the caller. If the router is down,
 * rate-limited, or the two points aren't road-connected (different
 * continents, say), it returns `{ geometry: null, reason }` and the client
 * falls back to a great-circle arc. A routing outage should degrade the look
 * of a video, never break the editor.
 */

// FOSSGIS community OSRM instances — free, keyless, fair-use. One host per
// travel profile; the path segment differs, so the profile is validated
// against this allowlist rather than interpolated from user input.
const UPSTREAM_BY_PROFILE: Record<string, string> = {
  car: 'https://routing.openstreetmap.de/routed-car/route/v1/driving',
  bike: 'https://routing.openstreetmap.de/routed-bike/route/v1/bike',
  foot: 'https://routing.openstreetmap.de/routed-foot/route/v1/foot',
};
// Rail has no OSRM instance; BRouter's public server has a 'rail' profile
// that follows OpenStreetMap railway tracks.
const RAIL_UPSTREAM = 'https://brouter.de/brouter';
const TIMEOUT_MS = 6000;
const RAIL_TIMEOUT_MS = 25000;
const MAX_POINTS = 1200;

export const runtime = 'nodejs';
// A rail route may need a couple of retries on a busy public router.
export const maxDuration = 30;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const from = parsePoint(searchParams.get('from'));
  const to = parsePoint(searchParams.get('to'));

  if (!from || !to) {
    return NextResponse.json(
      { geometry: null, reason: 'bad-coordinates' },
      { status: 400 },
    );
  }

  const requested = searchParams.get('profile') ?? 'car';
  if (requested === 'rail') return rail(from, to);
  const profile = requested in UPSTREAM_BY_PROFILE ? requested : 'car';
  // ROUTER_URL overrides every profile (used by tests against a mock).
  const base = process.env.ROUTER_URL ?? UPSTREAM_BY_PROFILE[profile]!;
  const url =
    `${base}/${from[0]},${from[1]};${to[0]},${to[1]}` +
    `?overview=full&geometries=geojson&alternatives=false&steps=false`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Mapmotion/0.1 (map animation tool)' },
    });
    if (!res.ok) return degraded(`upstream-${res.status}`);

    const json = (await res.json()) as {
      code?: string;
      routes?: Array<{
        distance?: number;
        duration?: number;
        geometry?: { coordinates?: LngLat[] };
      }>;
    };
    if (json.code !== 'Ok' || !json.routes?.length) {
      return degraded(`upstream-code-${json.code ?? 'none'}`);
    }

    const coords = json.routes[0]!.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) {
      return degraded('no-geometry');
    }

    // Simplify server-side: the client never needs the raw thousands of
    // points, and this keeps the response small.
    let geometry = simplifyLine(coords, 0.0015);
    if (geometry.length > MAX_POINTS) {
      geometry = simplifyLine(coords, 0.006);
    }

    return NextResponse.json(
      {
        geometry,
        profile,
        distanceMeters: json.routes[0]!.distance ?? null,
        durationSeconds: json.routes[0]!.duration ?? null,
        points: geometry.length,
        rawPoints: coords.length,
      },
      { headers: { 'Cache-Control': 'public, max-age=86400' } },
    );
  } catch (e) {
    return degraded(
      (e as Error)?.name === 'AbortError' ? 'timeout' : 'unreachable',
    );
  } finally {
    clearTimeout(timer);
  }
}

type RailHit = { coords: LngLat[]; length: number | null; time: number | null };

/** One BRouter rail request. Null on any miss (BRouter answers 400 when a
 *  point is too far from a track to snap to). */
async function brouterRail(a: LngLat, b: LngLat, signal: AbortSignal, why: string[]): Promise<RailHit | null> {
  const base = process.env.RAIL_ROUTER_URL ?? RAIL_UPSTREAM;
  const url = `${base}?lonlats=${a[0]},${a[1]}|${b[0]},${b[1]}&profile=rail&alternativeidx=0&format=geojson`;
  // The public server stops long requests when it is busy ("killed by
  // thread-priority-watchdog"); a short wait and a retry usually gets through.
  let res: Response | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    res = await fetch(url, { signal, headers: { 'User-Agent': 'Mapmotion/0.1 (map animation tool)' } });
    if (res.ok) break;
    const text = (await res.text().catch(() => '')).slice(0, 80);
    why.push(`${res.status} ${text.trim()}`);
    if (!/watchdog|busy|timeout/i.test(text)) return null;
    await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
  }
  if (!res?.ok) return null;
  const json = (await res.json()) as {
    features?: Array<{ properties?: Record<string, string>; geometry?: { coordinates?: number[][] } }>;
  };
  const f = json.features?.[0];
  const raw = f?.geometry?.coordinates;
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const length = Number(f?.properties?.['track-length']);
  const time = Number(f?.properties?.['total-time']);
  return {
    coords: raw.map((c) => [c[0]!, c[1]!] as LngLat),
    length: Number.isFinite(length) ? length : null,
    time: Number.isFinite(time) ? time : null,
  };
}

/** The nearest railway station to a point (Photon), within ~20 km. */
async function nearestStation(p: LngLat, signal: AbortSignal): Promise<LngLat | null> {
  const base = process.env.STATION_LOOKUP_URL ?? 'https://photon.komoot.io/reverse';
  const url = `${base}?lon=${p[0]}&lat=${p[1]}&osm_tag=railway:station&radius=20&limit=1`;
  try {
    const res = await fetch(url, { signal, headers: { 'User-Agent': 'Mapmotion/0.1 (map animation tool)' } });
    if (!res.ok) return null;
    const json = (await res.json()) as { features?: Array<{ geometry?: { coordinates?: number[] } }> };
    const c = json.features?.[0]?.geometry?.coordinates;
    return c && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? [c[0]!, c[1]!] : null;
  } catch {
    return null;
  }
}

const kmBetween = (a: LngLat, b: LngLat) =>
  Math.hypot((a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180), a[1] - b[1]) * 111;

/** The first attempt that finds a route, or null when none does. */
function firstHit(attempts: Promise<RailHit | null>[]): Promise<RailHit | null> {
  return new Promise((resolve) => {
    let left = attempts.length;
    for (const a of attempts) {
      a.then(
        (h) => {
          if (h) resolve(h);
          else if (--left === 0) resolve(null);
        },
        () => {
          if (--left === 0) resolve(null);
        },
      );
    }
  });
}

/**
 * A long rail route asked in `parts` pieces, joined at the stations nearest
 * evenly spaced points on the straight line. Null if any piece fails.
 */
async function inPieces(from: LngLat, to: LngLat, parts: number, signal: AbortSignal, why: string[]): Promise<RailHit | null> {
  const mids = await Promise.all(
    Array.from({ length: parts - 1 }, (_, i) => {
      const t = (i + 1) / parts;
      return nearestStation([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t], signal);
    }),
  );
  const [sa, sb] = await Promise.all([nearestStation(from, signal), nearestStation(to, signal)]);
  const points = [sa ?? from, ...mids.filter((m): m is LngLat => !!m), sb ?? to];
  const legs = await Promise.all(points.slice(1).map((b, i) => brouterRail(points[i]!, b, signal, why)));
  if (legs.some((l) => !l)) return null;
  const coords: LngLat[] = [];
  let length = 0, time = 0;
  for (const l of legs as RailHit[]) {
    coords.push(...(coords.length ? l.coords.slice(1) : l.coords));
    length += l.length ?? 0;
    time += l.time ?? 0;
  }
  why.push(`joined ${legs.length} pieces`);
  return { coords, length: length || null, time: time || null };
}

async function rail(from: LngLat, to: LngLat) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), RAIL_TIMEOUT_MS);
  try {
    // A city centre is often too far from a track for BRouter to snap to,
    // so a miss is retried from the nearest stations.
    const why: string[] = [];
    const whole = async (): Promise<RailHit | null> => {
      let h = await brouterRail(from, to, ctrl.signal, why);
      if (!h) {
        const [sa, sb] = await Promise.all([nearestStation(from, ctrl.signal), nearestStation(to, ctrl.signal)]);
        why.push(`stations ${sa ? 'found' : 'none'}/${sb ? 'found' : 'none'}`);
        if (sa || sb) h = await brouterRail(sa ?? from, sb ?? to, ctrl.signal, why);
      }
      return h;
    };
    // The busy public router turns long searches away, so a long leg is also
    // asked in pieces between stations along the way, at the same time; the
    // first complete answer wins.
    const km = kmBetween(from, to);
    const attempts = [whole()];
    if (km > 250) attempts.push(inPieces(from, to, Math.ceil(km / 220), ctrl.signal, why));
    const hit = await firstHit(attempts);
    if (!hit) return degraded(`no-rail-route: ${why.join('; ')}`);
    const coords = hit.coords;
    // A snap far from the stop means there is no railway there, and an arc
    // reads better than a long detour.
    if (kmBetween(coords[0]!, from) > 25 || kmBetween(coords[coords.length - 1]!, to) > 25) {
      return degraded('no-rail-nearby');
    }
    let geometry = simplifyLine(coords, 0.0015);
    if (geometry.length > MAX_POINTS) geometry = simplifyLine(coords, 0.006);
    // Start and end exactly at the stops, so the train leaves from the pin.
    geometry = [from, ...geometry, to];
    return NextResponse.json(
      {
        geometry,
        profile: 'rail',
        distanceMeters: hit.length,
        durationSeconds: hit.time,
        points: geometry.length,
        rawPoints: coords.length,
      },
      { headers: { 'Cache-Control': 'public, max-age=86400' } },
    );
  } catch (e) {
    return degraded((e as Error)?.name === 'AbortError' ? 'timeout' : 'unreachable');
  } finally {
    clearTimeout(timer);
  }
}

/** A routing miss is a normal, successful response — the client arcs instead. */
function degraded(reason: string) {
  return NextResponse.json({ geometry: null, reason }, { status: 200 });
}

function parsePoint(raw: string | null): LngLat | null {
  if (!raw) return null;
  const [lng, lat] = raw.split(',').map(Number);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  if (lng! < -180 || lng! > 180 || lat! < -85 || lat! > 85) return null;
  return [lng!, lat!];
}
