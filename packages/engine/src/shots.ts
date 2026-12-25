/**
 * Camera shots other than the default stop-to-stop flight:
 *  - 'whole': the whole route in frame from start to finish, turning slowly.
 *  - 'follow': a chase camera that stays on the vehicle along every leg.
 * Both rewrite the camera track of a compiled project and touch nothing else,
 * so routes, pins and timing are identical whichever shot is chosen.
 */
import { project as toWorld, unproject } from './camera';
import { zoomForSpan, clampZoom } from './framing';
import { bearingBetween, cumulativeDistances, distanceMeters, pointAtProgress, unwrapLng, wrapLng } from './geo';
import { ease } from './easing';
import type { CameraKeyframe, LngLat, Project } from './types';

export type CameraShot = 'stops' | 'whole' | 'follow';
export const CAMERA_SHOTS: { id: CameraShot; label: string; hint: string }[] = [
  { id: 'stops', label: 'Stop to stop', hint: 'Fly from place to place, settling on each stop' },
  { id: 'whole', label: 'Whole route', hint: 'Keep the whole trip in frame' },
  { id: 'follow', label: 'Follow', hint: 'Chase the vehicle along the route' },
];
export function isCameraShot(v: unknown): v is CameraShot {
  return v === 'stops' || v === 'whole' || v === 'follow';
}

const norm = (b: number) => ((b % 360) + 360) % 360;

/** Centre and zoom that fit every point, with a margin. */
export function fitBounds(points: readonly LngLat[], width: number, height: number, margin = 0.16): { center: LngLat; zoom: number } {
  const ref = points[0]?.[0] ?? 0;
  const xy = points.map(([lng, lat]) => toWorld([unwrapLng(lng, ref), lat]));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of xy) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const c = unproject([(x0 + x1) / 2, (y0 + y1) / 2]);
  const dx = Math.max(1e-6, x1 - x0);
  const dy = Math.max(1e-6, y1 - y0);
  const zoom = Math.log2(Math.min((width * (1 - 2 * margin)) / dx, (height * (1 - 2 * margin)) / dy));
  return { center: [wrapLng(c[0]), c[1]], zoom: clampZoom(Math.min(zoom, 11)) };
}

export function applyShot(
  p: Project,
  shot: CameraShot | undefined,
  opts: { pitch: number; bearing: number; travel: boolean; orbitDeg: number },
): Project {
  if (!shot || shot === 'stops' || p.routes.length === 0) return p;
  const { width, height, durationMs } = p.format;
  const pitch = opts.pitch;

  if (shot === 'whole') {
    const pts: LngLat[] = [...p.markers.map((m) => m.coordinate), ...p.routes.flatMap((r) => r.coordinates)];
    const { center, zoom } = fitBounds(pts, width, height);
    const camera: CameraKeyframe[] = [
      { tMs: 0, camera: { center, zoom, bearing: norm(opts.bearing), pitch } },
      // A slow half-orbit's worth of turn over the video keeps it alive.
      { tMs: durationMs, camera: { center, zoom, bearing: norm(opts.bearing + opts.orbitDeg * 2), pitch }, easing: 'linear' },
    ];
    return { ...p, camera };
  }

  // Chase camera.
  const viewport = Math.min(width, height);
  const legZoom = p.routes.map((r) => {
    let m = r.distanceMeters ?? 0;
    if (!m) for (let i = 1; i < r.coordinates.length; i++) m += distanceMeters(r.coordinates[i - 1]!, r.coordinates[i]!);
    const mid = r.coordinates[Math.floor(r.coordinates.length / 2)]!;
    // Close enough to feel like riding along, far enough to see where it's going.
    return Math.min(12.5, Math.max(3.2, zoomForSpan(Math.max(1500, m * 0.3), viewport, mid[1], 1)));
  });
  const camera: CameraKeyframe[] = [];
  let heading = opts.bearing;
  const bearingAt = (coords: LngLat[], cum: number[], prog: number): number => {
    if (!opts.travel) return opts.bearing;
    const a = pointAtProgress(coords, cum, Math.max(0, prog - 0.01));
    const b = pointAtProgress(coords, cum, Math.min(1, prog + 0.01));
    if (!a || !b || distanceMeters(a.coordinate, b.coordinate) < 1) return heading;
    return bearingBetween(a.coordinate, b.coordinate) + opts.bearing;
  };
  let unwrapped = opts.bearing;
  const push = (tMs: number, center: LngLat, zoom: number, bearing: number) => {
    // Keep bearings continuous so the camera never spins the long way round.
    const d = ((((bearing - unwrapped) % 360) + 540) % 360) - 180;
    unwrapped += d;
    const prev = camera[camera.length - 1];
    if (prev && tMs <= prev.tMs) return;
    camera.push({ tMs, camera: { center, zoom, bearing: unwrapped, pitch }, easing: 'linear', rho: 0.8 });
  };
  const firstStop = p.routes[0]!.coordinates[0]!;
  push(0, firstStop, legZoom[0]!, bearingAt(p.routes[0]!.coordinates, cumulativeDistances(p.routes[0]!.coordinates), 0));
  p.routes.forEach((r, i) => {
    const coords = r.coordinates;
    const cum = cumulativeDistances(coords);
    const z = legZoom[i]!;
    push(r.startMs, coords[0]!, z, bearingAt(coords, cum, 0));
    const span = Math.max(1, r.endMs - r.startMs);
    const step = 200;
    for (let t = r.startMs + step; t < r.endMs; t += step) {
      const prog = ease(r.easing ?? 'easeInOutSine', (t - r.startMs) / span);
      const at = pointAtProgress(coords, cum, prog);
      if (!at) continue;
      heading = bearingAt(coords, cum, prog);
      push(t, at.coordinate, z, heading);
    }
    push(r.endMs, coords[coords.length - 1]!, z, bearingAt(coords, cum, 1));
  });
  const last = p.routes[p.routes.length - 1]!;
  const end = last.coordinates[last.coordinates.length - 1]!;
  push(durationMs, end, legZoom[legZoom.length - 1]!, heading);
  return { ...p, camera: camera.map((k) => ({ ...k, camera: { ...k.camera, bearing: norm(k.camera.bearing) } })) };
}
