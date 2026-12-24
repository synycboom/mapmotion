import type { EasingId, LngLat } from './types';
import { ease } from './easing';
import { bearingBetween, destination, distanceMeters } from './geo';

/**
 * Annotations: text, images and shapes anchored to the map.
 *
 * One object model rather than three features, because they differ only in
 * what they draw. Everything else — anchoring, timing, entrance, exit,
 * opacity — is shared, and building them separately would mean writing that
 * three times and having three subtly different answers to "when does it
 * disappear".
 *
 * Pure and DOM-free: the ring and arrowhead maths is exactly the sort of
 * thing that is obvious until you get the winding order wrong, and it is far
 * cheaper to catch that in Node than by looking at a map.
 */

export type ShapeKind = 'line' | 'arrow' | 'rect' | 'circle' | 'path';
export type AnnotationKind = 'text' | 'image' | ShapeKind;

export interface AnnotationSpec {
  id: AnnotationKind;
  label: string;
  glyph: string;
  /** How many clicks it takes to place. */
  points: 1 | 2;
  hint: string;
}

export const ANNOTATION_KINDS: readonly AnnotationSpec[] = [
  { id: 'text', label: 'Text', glyph: 'T', points: 1, hint: 'A label pinned to a place' },
  { id: 'arrow', label: 'Arrow', glyph: '↗', points: 2, hint: 'Movement, flow, direction' },
  { id: 'line', label: 'Line', glyph: '╱', points: 2, hint: 'A border, a boundary, a link' },
  { id: 'rect', label: 'Box', glyph: '▭', points: 2, hint: 'Frame an area' },
  { id: 'circle', label: 'Circle', glyph: '◯', points: 2, hint: 'A radius around a point' },
  { id: 'path', label: 'Pen', glyph: '✍', points: 2, hint: 'Draw freehand; end where you started to fill it' },
  { id: 'image', label: 'Image', glyph: '🖼', points: 1, hint: 'A logo or picture on the map' },
];

export function annotationSpec(kind: string): AnnotationSpec | undefined {
  return ANNOTATION_KINDS.find((k) => k.id === kind);
}

interface Common {
  id: string;
  /** Anchor points. One for text/image, two for every shape. */
  coordinates: LngLat[];
  color: string;
  opacity: number;
  enterMs: number;
  enterDurationMs: number;
  /** When it starts leaving. `null` means it stays to the end. */
  exitMs: number | null;
  exitDurationMs: number;
  easing?: EasingId;
  /**
   * Degrees clockwise, in the plane of the map (so it turns with the map
   * when the camera rotates). Boxes, text and images use it; lines, arrows
   * and drawn paths store their turned points instead.
   */
  rotation?: number;
}

export interface TextAnnotation extends Common {
  kind: 'text';
  text: string;
  fontSize: number;
  haloColor: string;
}

export interface ImageAnnotation extends Common {
  kind: 'image';
  imageUrl: string;
  /** Rendered width in pixels at scale 1. */
  sizePx: number;
}

export interface ShapeAnnotation extends Common {
  kind: ShapeKind;
  widthPx: number;
  fillColor: string;
  fillOpacity: number;
  dashed: boolean;
  /** For a drawn path: join the last point back to the first and fill it. */
  closed?: boolean;
}

export type Annotation = TextAnnotation | ImageAnnotation | ShapeAnnotation;

export const DEFAULT_ANNOTATION = {
  color: '#e8590c',
  haloColor: '#0e1726',
  fillColor: '#e8590c',
  fillOpacity: 0.2,
  opacity: 1,
  fontSize: 18,
  widthPx: 3,
  sizePx: 80,
  enterDurationMs: 500,
  exitDurationMs: 400,
  dashed: false,
} as const;

export interface AnnotationState {
  /** Combined entrance/exit fade, 0–1. */
  opacity: number;
  /**
   * Draw-on progress for lines and arrows, 0–1. Shapes with a fill use it as
   * a scale instead, so a circle grows out of its centre.
   */
  progress: number;
}

/**
 * Evaluate every annotation at an instant.
 *
 * Entrance and exit are separate windows rather than one "visible from/to",
 * because a hard cut on a map annotation looks like a rendering glitch — the
 * eye reads a shape appearing instantly as a bug and a shape fading in as a
 * decision.
 */
export function annotationsAt(
  annotations: readonly Annotation[],
  tMs: number,
): Record<string, AnnotationState> {
  const out: Record<string, AnnotationState> = {};
  for (const a of annotations) {
    // A note set to appear "from the start" is simply there on the first
    // frame. Fading it in from 0 left it invisible exactly where you drew it
    // when you drew it at the start, which read as the shape not working.
    const enterLocal = a.enterMs <= 0 ? 1 : (tMs - a.enterMs) / Math.max(1, a.enterDurationMs);
    const entering = ease(a.easing ?? 'easeOutCubic', enterLocal);

    let leaving = 1;
    if (a.exitMs !== null && a.exitMs !== undefined) {
      const exitLocal = (tMs - a.exitMs) / Math.max(1, a.exitDurationMs);
      leaving = 1 - ease('easeInCubic', exitLocal);
    }

    out[a.id] = {
      opacity: clamp01(a.opacity) * entering * leaving,
      progress: entering,
    };
  }
  return out;
}

/**
 * Rectangle ring from two opposite corners.
 *
 * Returned closed (first point repeated) and counter-clockwise, which is what
 * GeoJSON wants for an exterior ring — get the winding wrong and some
 * renderers fill the entire rest of the world instead.
 */
export function rectRing(a: LngLat, b: LngLat, rotation = 0): LngLat[] {
  if (rotation % 360 !== 0) return rotatedRectRing(a, b, rotation);
  const west = Math.min(a[0], b[0]);
  const east = Math.max(a[0], b[0]);
  const south = Math.min(a[1], b[1]);
  const north = Math.max(a[1], b[1]);
  return [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
    [west, south],
  ];
}

/**
 * Circle ring around a centre, through a point on its edge.
 *
 * A true geodesic circle, not an ellipse in degrees: at 60° latitude a
 * "circle" drawn by adding a constant to longitude and latitude is twice as
 * wide as it is tall, which looks like a bug at exactly the latitudes most of
 * our users live at.
 */
export function circleRing(centre: LngLat, edge: LngLat, steps = 64): LngLat[] {
  const radius = distanceMeters(centre, edge);
  const n = Math.max(8, Math.round(steps));
  const ring: LngLat[] = [];
  for (let i = 0; i < n; i++) {
    ring.push(destination(centre, (i * 360) / n, radius));
  }
  ring.push(ring[0]!);
  return ring;
}

/**
 * The two barbs of an arrowhead at `to`, coming from `from`.
 *
 * Sized in metres so the head scales with the map rather than staying a fixed
 * pixel size that swamps a short arrow and vanishes on a long one. Capped at
 * a third of the shaft for the same reason.
 */
export function arrowHead(from: LngLat, to: LngLat, spreadDeg = 28): LngLat[][] {
  const length = distanceMeters(from, to);
  if (length < 1) return [];
  const head = Math.min(length / 3, Math.max(length * 0.12, 1));
  const back = (bearingBetween(from, to) + 180) % 360;
  return [
    [to, destination(to, (back - spreadDeg + 360) % 360, head)],
    [to, destination(to, (back + spreadDeg) % 360, head)],
  ];
}

/** Is this kind drawn as a filled polygon? */
export function isFilled(kind: AnnotationKind, closed = false): boolean {
  return kind === 'rect' || kind === 'circle' || (kind === 'path' && closed);
}

/** Is this kind drawn as a line? */
export function isStroked(kind: AnnotationKind): boolean {
  return kind === 'line' || kind === 'arrow' || kind === 'rect' || kind === 'circle' || kind === 'path';
}

/**
 * Do these coordinates describe a drawable annotation?
 *
 * Two-point shapes placed with both clicks in the same spot produce a
 * zero-size rectangle or a zero-radius circle — invisible, un-selectable, and
 * indistinguishable from a bug when the user wonders where their shape went.
 */
export function isPlaceable(kind: AnnotationKind, coordinates: readonly LngLat[]): boolean {
  const spec = annotationSpec(kind);
  if (!spec) return false;
  if (coordinates.length < spec.points) return false;
  if (spec.points === 1) return true;
  return distanceMeters(coordinates[0]!, coordinates[1]!) > 1;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Web Mercator, normalised to 0–1 with y growing south: the plane the map is
 * drawn in, so a turn or a stretch here looks the same turn or stretch on
 * screen at any zoom (until the camera tilts).
 */
export function toMercator([lng, lat]: LngLat): [number, number] {
  const y = Math.max(-85.0511, Math.min(85.0511, lat));
  const s = Math.sin((y * Math.PI) / 180);
  return [(lng + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
}

export function fromMercator([x, y]: readonly [number, number]): LngLat {
  const lng = x * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
  return [lng, lat];
}

/** Turn a point about a centre, clockwise on screen, in the Mercator plane. */
export function rotateAbout(p: LngLat, centre: LngLat, deg: number): LngLat {
  const [px, py] = toMercator(p);
  const [cx, cy] = toMercator(centre);
  const r = (deg * Math.PI) / 180;
  const dx = px - cx;
  const dy = py - cy;
  return fromMercator([cx + dx * Math.cos(r) - dy * Math.sin(r), cy + dx * Math.sin(r) + dy * Math.cos(r)]);
}

/** The middle of a box given by two corners, in the Mercator plane. */
export function boxCentre(a: LngLat, b: LngLat): LngLat {
  const [ax, ay] = toMercator(a);
  const [bx, by] = toMercator(b);
  return fromMercator([(ax + bx) / 2, (ay + by) / 2]);
}

function rotatedRectRing(a: LngLat, b: LngLat, rotation: number): LngLat[] {
  const c = boxCentre(a, b);
  const corners: LngLat[] = rectRing(a, b).slice(0, 4).map((p) => rotateAbout(p, c, rotation));
  return [...corners, corners[0]!];
}
