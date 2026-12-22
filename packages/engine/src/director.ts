import type { LngLat } from './types';
import type { TripStop } from './compile';
import type { TravelMode } from './travel';

/**
 * Checks for the AI Director.
 *
 * The Director is an agent network that runs in the visitor's browser and
 * edits the trip through the same state the editor's own controls use. Every
 * change it asks for passes through one of these checks first. A check never
 * changes anything: it returns the cleaned values, or a refusal with a reason
 * the agent can pass on to the visitor.
 *
 * Refusals are returned, never thrown. The agent runtime reports a thrown
 * error as "unknown outcome", which tells the model the change may have
 * happened. A refusal tells it nothing changed.
 */

export interface DirectorRefusal {
  ok: false;
  reason: string;
  field?: string;
}

export const DIRECTOR_LIMITS = {
  minStops: 2,
  maxStops: 12,
  maxStopName: 60,
  maxTitle: 60,
  maxSubtitle: 80,
  minSpeed: 0.5,
  maxSpeed: 2,
  minArc: 0.8,
  maxArc: 3,
  maxOrbit: 45,
  maxPitch: 60,
} as const;

/**
 * Modes the Director may choose. 'file' (an imported GPX/KML track) is left
 * out: it needs a file only the visitor can supply.
 */
export const DIRECTOR_MODES: readonly TravelMode[] = [
  'air',
  'car',
  'train',
  'sea',
  'bike',
  'walk',
  'moto',
  'direct',
];

export interface TripPlanInput {
  stops: Array<{ name: string; lng: number; lat: number }>;
  legModes?: string[];
}

export interface CheckedTrip {
  ok: true;
  stops: TripStop[];
  legModes: TravelMode[];
}

function refuse(reason: string, field?: string): DirectorRefusal {
  return field ? { ok: false, reason, field } : { ok: false, reason };
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Check a whole trip: an ordered list of stops and how to travel each leg.
 *
 * Coordinates must be real numbers inside the range the map can show (the
 * same latitude bound the URL decoder uses), so a plan the agent made up
 * from nothing fails here rather than flying the camera to NaN.
 */
export function checkTripPlan(input: TripPlanInput): CheckedTrip | DirectorRefusal {
  const L = DIRECTOR_LIMITS;
  if (!input || !Array.isArray(input.stops)) return refuse('A trip needs a list of stops.', 'stops');
  const raw = input.stops;
  if (raw.length < L.minStops) {
    return refuse(`A trip needs at least ${L.minStops} stops.`, 'stops');
  }
  if (raw.length > L.maxStops) {
    return refuse(`The Director can place at most ${L.maxStops} stops.`, 'stops');
  }
  const stops: TripStop[] = [];
  for (let i = 0; i < raw.length; i++) {
    const s = raw[i];
    if (!s || typeof s !== 'object') return refuse(`Stop ${i + 1} is not a place.`, `stops[${i}]`);
    const name = typeof s.name === 'string' ? s.name.replace(/\s+/g, ' ').trim() : '';
    if (!name) return refuse(`Stop ${i + 1} has no name.`, `stops[${i}].name`);
    if (name.length > L.maxStopName) {
      return refuse(`Stop ${i + 1}'s name is longer than ${L.maxStopName} characters.`, `stops[${i}].name`);
    }
    if (!isNum(s.lng) || s.lng < -180 || s.lng > 180) {
      return refuse(`Stop ${i + 1} (${name}) needs a longitude between -180 and 180.`, `stops[${i}].lng`);
    }
    if (!isNum(s.lat) || s.lat < -85 || s.lat > 85) {
      return refuse(`Stop ${i + 1} (${name}) needs a latitude between -85 and 85.`, `stops[${i}].lat`);
    }
    const coordinate: LngLat = [round4(s.lng), round4(s.lat)];
    stops.push({ name, coordinate });
  }
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!.coordinate;
    const b = stops[i]!.coordinate;
    if (a[0] === b[0] && a[1] === b[1]) {
      return refuse(
        `Stops ${i} and ${i + 1} are at the same place. Remove one, or use another place.`,
        `stops[${i}]`,
      );
    }
  }

  const legs = stops.length - 1;
  const modesIn = input.legModes ?? [];
  if (!Array.isArray(modesIn)) return refuse('legModes must be a list.', 'legModes');
  if (modesIn.length > legs) {
    return refuse(`There are ${legs} legs between ${stops.length} stops, but ${modesIn.length} travel modes.`, 'legModes');
  }
  const legModes: TravelMode[] = [];
  for (let i = 0; i < legs; i++) {
    const m = modesIn[i] ?? 'air';
    if (!(DIRECTOR_MODES as readonly string[]).includes(m)) {
      return refuse(`Leg ${i + 1} has an unknown travel mode "${m}". Use one of: ${DIRECTOR_MODES.join(', ')}.`, `legModes[${i}]`);
    }
    legModes.push(m as TravelMode);
  }
  return { ok: true, stops, legModes };
}

export interface LookInput {
  styleId?: string;
  format?: string;
  speed?: number;
  zoomPreset?: string;
  bearingMode?: string;
  orbit?: number;
  arc?: number;
  globe?: boolean;
  pitch?: number;
}

export interface LookOptions {
  styleIds: readonly string[];
  formats: readonly string[];
  zoomPresets: readonly string[];
  bearingModes: readonly string[];
}

export interface CheckedLook {
  ok: true;
  patch: {
    styleId?: string;
    format?: string;
    speed?: number;
    zoomPreset?: string;
    bearingMode?: string;
    orbit?: number;
    arc?: number;
    globe?: boolean;
    pitch?: number;
  };
}

/**
 * Check a change to how the video looks and moves. Every field is optional;
 * at least one must be given. Only the fields given change.
 */
export function checkLook(input: LookInput, opts: LookOptions): CheckedLook | DirectorRefusal {
  const L = DIRECTOR_LIMITS;
  if (!input || typeof input !== 'object') return refuse('Nothing to change.');
  const patch: CheckedLook['patch'] = {};
  const oneOf = (field: keyof LookInput, list: readonly string[]): DirectorRefusal | null => {
    const v = input[field];
    if (v === undefined) return null;
    if (typeof v !== 'string' || !list.includes(v)) {
      return refuse(`Unknown ${String(field)} "${String(v)}". Use one of: ${list.join(', ')}.`, String(field));
    }
    (patch as Record<string, unknown>)[field] = v;
    return null;
  };
  const inRange = (field: keyof LookInput, min: number, max: number, label: string): DirectorRefusal | null => {
    const v = input[field];
    if (v === undefined) return null;
    if (!isNum(v) || v < min || v > max) {
      return refuse(`${label} must be between ${min} and ${max}.`, String(field));
    }
    (patch as Record<string, unknown>)[field] = v;
    return null;
  };
  const problems = [
    oneOf('styleId', opts.styleIds),
    oneOf('format', opts.formats),
    oneOf('zoomPreset', opts.zoomPresets),
    oneOf('bearingMode', opts.bearingModes),
    inRange('speed', L.minSpeed, L.maxSpeed, 'Speed'),
    inRange('orbit', -L.maxOrbit, L.maxOrbit, 'Orbit'),
    inRange('arc', L.minArc, L.maxArc, 'Arc'),
    inRange('pitch', 0, L.maxPitch, 'Pitch'),
  ];
  const first = problems.find((p) => p !== null);
  if (first) return first;
  if (input.globe !== undefined) {
    if (typeof input.globe !== 'boolean') return refuse('globe must be true or false.', 'globe');
    patch.globe = input.globe;
  }
  if (Object.keys(patch).length === 0) {
    return refuse('Give at least one setting to change.');
  }
  if (patch.orbit !== undefined) patch.orbit = Math.round(patch.orbit);
  if (patch.pitch !== undefined) patch.pitch = Math.round(patch.pitch);
  return { ok: true, patch };
}

export interface TitlesInput {
  title?: string;
  subtitle?: string;
  outro?: boolean;
}

export interface CheckedTitles {
  ok: true;
  patch: { title?: string; subtitle?: string; outro?: boolean };
}

/** Check the title card text. An empty string removes that line. */
export function checkTitles(input: TitlesInput): CheckedTitles | DirectorRefusal {
  const L = DIRECTOR_LIMITS;
  if (!input || typeof input !== 'object') return refuse('Nothing to change.');
  const patch: CheckedTitles['patch'] = {};
  for (const [field, max] of [
    ['title', L.maxTitle],
    ['subtitle', L.maxSubtitle],
  ] as const) {
    const v = input[field];
    if (v === undefined) continue;
    if (typeof v !== 'string') return refuse(`${field} must be text.`, field);
    const clean = v.replace(/\s+/g, ' ').trim();
    if (clean.length > max) return refuse(`The ${field} is longer than ${max} characters.`, field);
    patch[field] = clean;
  }
  if (input.outro !== undefined) {
    if (typeof input.outro !== 'boolean') return refuse('outro must be true or false.', 'outro');
    patch.outro = input.outro;
  }
  if (Object.keys(patch).length === 0) return refuse('Give a title, a subtitle or the outro setting.');
  return { ok: true, patch };
}

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}
