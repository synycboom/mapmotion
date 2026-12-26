import {
  ARC,
  clampArc,
  clampOrbit,
  clampZoom,
  codeToMode,
  DEFAULT_ORBIT_DEG,
  isBearingMode,
  modeToCode,
  zoomPreset,
  type BearingMode,
  type EasingId,
  type LegMode,
  type TripStop,
} from '@mapmotion/engine';

/**
 * Project state <-> URL. Lets a map be linked, bookmarked and reloaded with
 * no backend at all — persistence before we have a database, and shareable
 * links for free.
 *
 * Kept human-readable rather than base64 so links are debuggable and
 * hand-editable: ?s=Bangkok,100.5,13.75~Tokyo,139.69,35.69&f=9x16
 */

export const FORMATS = {
  '16x9': { width: 1280, height: 720, label: '16:9 · landscape' },
  '9x16': { width: 720, height: 1280, label: '9:16 · vertical' },
  '1x1': { width: 1080, height: 1080, label: '1:1 · square' },
} as const;

export type FormatId = keyof typeof FORMATS;

export interface MapAppearance {
  /** Per-category label visibility. */
  labels: { places: boolean; countries: boolean; roads: boolean; water: boolean; pois: boolean };
  projection: 'mercator' | 'globe';
  terrain: boolean;
  pitch: number;
  /** How many place names: every town, major cities, countries, none. */
  labelDensity?: 'all' | 'cities' | 'countries' | 'none';
  /** Label language: 'default', 'local' or a language code. */
  labelLang?: string;
  /** Latitude and longitude grid. */
  grid?: boolean;
}

export const DEFAULT_APPEARANCE: MapAppearance = {
  labels: { places: true, countries: true, roads: true, water: true, pois: true },
  projection: 'mercator',
  terrain: false,
  pitch: 0,
};

const LABEL_ORDER = ['places', 'countries', 'roads', 'water', 'pois'] as const;

/**
 * Easings offered in the UI, in the order they're shown.
 *
 * 'Flowing' is first because it is the default and the only one that behaves
 * correctly in a chain — the others all stop the camera dead at the keyframe,
 * which is fine for a single leg and reads as a stutter across a whole trip.
 * They stay offered because a deliberate hard stop on one leg is a legitimate
 * thing to want.
 */
export const EASING_CHOICES: readonly { id: EasingId; label: string }[] = [
  { id: 'glide', label: 'Flowing' },
  { id: 'easeInOutCubic', label: 'Smooth' },
  { id: 'easeInOutSine', label: 'Gentle' },
  { id: 'easeOutCubic', label: 'Snap out' },
  { id: 'easeInCubic', label: 'Ramp up' },
  { id: 'linear', label: 'Constant' },
];

const EASING_CODES: Record<EasingId, string> = {
  glide: 'g',
  easeInOutCubic: 'c',
  easeInOutSine: 's',
  easeOutCubic: 'o',
  easeInCubic: 'i',
  linear: 'l',
};

function easingFromCode(code: string | null): EasingId | null {
  const hit = (Object.keys(EASING_CODES) as EasingId[]).find(
    (k) => EASING_CODES[k] === code,
  );
  return hit ?? null;
}

/** How the camera frames, moves and turns. */
export interface CameraSettings {
  /** A ZOOM_PRESETS id, or 'auto' to derive framing from the trip. */
  zoomPreset: string;
  /** van Wijk rho — how high the camera arcs between stops. */
  arc: number;
  bearingMode: BearingMode;
  /** Rotation in degrees; an offset on top of the heading in 'travel' mode. */
  bearing: number;
  /** Degrees the camera turns around each stop during its dwell. */
  orbit: number;
  easing: EasingId;
  /** Per-stop zoom override, parallel to stops. `null` = use the preset. */
  stopZooms: (number | null)[];
  /** Per-stop rotation saved from the map ("Use this view"), parallel to stops. */
  stopBearings?: (number | null)[];
  /** Per-stop tilt saved from the map, parallel to stops. */
  stopPitches?: (number | null)[];
  /** 'stops' (default), 'whole' route in frame, or 'follow' the vehicle. */
  shot?: 'stops' | 'whole' | 'follow';
}

export const DEFAULT_CAMERA: CameraSettings = {
  zoomPreset: 'auto',
  arc: ARC.default,
  bearingMode: 'fixed',
  bearing: 0,
  orbit: DEFAULT_ORBIT_DEG,
  // 'glide' rather than 'easeInOutCubic'. This value is passed straight
  // through to compileTrip as `travelEasing`, so it — not the compiler's own
  // fallback — is what every real user gets.
  easing: 'glide',
  stopZooms: [],
};

const STOP_ZOOM_SEP = '_';
const STOP_ZOOM_AUTO = '-';

export interface UrlState {
  stops: TripStop[];
  appearance: MapAppearance;
  camera: CameraSettings;
  /** Per-leg travel mode; length is stops.length - 1. */
  legModes: LegMode[];
  format: FormatId;
  styleId: string;
  speed: number;
  /**
   * Output resolution multiplier (0.25–1). 1 is full quality; lower values
   * render a faster draft. Also what CI uses to keep software-GL renders
   * quick.
   */
  res: number;
}

/** Output size: 720p (the default), 1080p (the size CapCut edits in) or 4K. */
export type Quality = '720' | '1080' | '2160';

/**
 * Even dimensions — H.264 requires them, and odd sizes break some encoders.
 * 1080p takes 16:9 to 1920x1080 and 9:16 to 1080x1920; the square is
 * already 1080.
 */
export function scaledDims(
  format: FormatId,
  res: number,
  quality: Quality = '720',
): { width: number; height: number } {
  const f = FORMATS[format];
  const up = quality === '1080' || quality === '2160' ? Number(quality) / Math.min(f.width, f.height) : 1;
  const even = (n: number) => Math.max(2, Math.round((n * res * up) / 2) * 2);
  return { width: even(f.width), height: even(f.height) };
}

const STOP_SEP = '~';
const FIELD_SEP = ',';

export function encodeState(s: UrlState): string {
  const params = new URLSearchParams();
  if (s.stops.length) {
    params.set(
      's',
      s.stops
        .map((st) =>
          [
            st.name.replace(/[~,]/g, ' '),
            st.coordinate[0].toFixed(4),
            st.coordinate[1].toFixed(4),
          ].join(FIELD_SEP),
        )
        .join(STOP_SEP),
    );
  }
  // Legs encode as one character each (see travel.ts for the code map).
  // Imported-track *geometry* is far too big for a URL, so a 't' leg
  // reloaded from a link arcs until re-imported.
  // Waypoints: indices of pass-through stops, e.g. via=1.3
  const via = s.stops.map((st, i) => (st.via ? i : -1)).filter((i) => i > 0 && i < s.stops.length - 1);
  if (via.length) params.set('via', via.join('.'));
  if (s.legModes.some((m) => m !== 'air')) {
    params.set('l', s.legModes.map(modeToCode).join(''));
  }
  // Appearance packs into short params so links stay readable.
  const a = s.appearance;
  const labelBits = LABEL_ORDER.map((k) => (a.labels[k] ? '1' : '0')).join('');
  if (labelBits !== '11111') params.set('lb', labelBits);
  if (a.projection !== 'mercator') params.set('prj', a.projection);
  if (a.terrain) params.set('ter', '1');
  if (a.pitch !== 0) params.set('pit', String(Math.round(a.pitch)));
  if (a.labelDensity && a.labelDensity !== 'all') params.set('ld', a.labelDensity);
  if (a.labelLang && a.labelLang !== 'default') params.set('lang', a.labelLang);
  if (a.grid) params.set('grid', '1');

  // Camera. Every one of these is omitted at its default so a plain trip link
  // stays short and readable.
  const c = s.camera;
  if (c.zoomPreset !== DEFAULT_CAMERA.zoomPreset) params.set('zm', c.zoomPreset);
  if (c.shot && c.shot !== 'stops') params.set('shot', c.shot);
  if (Math.abs(c.arc - DEFAULT_CAMERA.arc) > 1e-6) params.set('arc', c.arc.toFixed(2));
  if (c.bearingMode !== 'fixed') params.set('bm', c.bearingMode);
  if (c.bearing !== 0) params.set('brg', String(Math.round(c.bearing)));
  // Compared with the default, not 0: a missing orb reads back as the
  // default 12°, so an orbit turned off has to be written as orb=0.
  if (Math.round(c.orbit) !== DEFAULT_CAMERA.orbit) params.set('orb', String(Math.round(c.orbit)));
  if (c.easing !== DEFAULT_CAMERA.easing) params.set('ez', EASING_CODES[c.easing]);
  // Per-stop zooms are only worth the URL bytes when at least one is set.
  const zooms = c.stopZooms.slice(0, s.stops.length);
  if (zooms.some((z) => z !== null && z !== undefined)) {
    params.set(
      'sz',
      Array.from({ length: s.stops.length }, (_, i) => {
        const z = zooms[i];
        return z === null || z === undefined ? STOP_ZOOM_AUTO : z.toFixed(1);
      }).join(STOP_ZOOM_SEP),
    );
  }

  // Rotation and tilt saved from the map, in the same shape as sz.
  for (const [key, list] of [['sb', c.stopBearings], ['sp', c.stopPitches]] as const) {
    const vals = (list ?? []).slice(0, s.stops.length);
    if (vals.some((v) => v !== null && v !== undefined)) {
      params.set(
        key,
        Array.from({ length: s.stops.length }, (_, i) => {
          const v = vals[i];
          return v === null || v === undefined ? STOP_ZOOM_AUTO : String(Math.round(v));
        }).join(STOP_ZOOM_SEP),
      );
    }
  }

  params.set('f', s.format);
  params.set('style', s.styleId);
  if (s.speed !== 1) params.set('spd', String(s.speed));
  if (s.res !== 1) params.set('res', String(s.res));
  return params.toString();
}

export function decodeState(
  search: string,
  fallback: UrlState,
): UrlState {
  const p = new URLSearchParams(search);

  const raw = p.get('s');
  let stops = fallback.stops;
  if (raw) {
    const parsed = raw
      .split(STOP_SEP)
      .map((chunk) => {
        const parts = chunk.split(FIELD_SEP);
        if (parts.length < 3) return null;
        const lng = Number(parts[parts.length - 2]);
        const lat = Number(parts[parts.length - 1]);
        const name = parts.slice(0, -2).join(FIELD_SEP).trim();
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
        if (lng < -180 || lng > 180 || lat < -85 || lat > 85) return null;
        return { name: name || 'Stop', coordinate: [lng, lat] as [number, number] };
      })
      .filter((x): x is TripStop => x !== null);
    if (parsed.length) stops = parsed;
  }
  const via = new Set((p.get('via') ?? '').split('.').filter(Boolean).map(Number));
  if (via.size) {
    stops = stops.map((st, i) => (via.has(i) && i > 0 && i < stops.length - 1 ? { ...st, via: true } : st));
  }

  const legRaw = p.get('l') ?? '';
  const legModes: LegMode[] = Array.from(
    { length: Math.max(0, stops.length - 1) },
    (_, i) => codeToMode(legRaw[i]),
  );

  const bits = p.get('lb') ?? '';
  const labels = { ...DEFAULT_APPEARANCE.labels };
  if (/^[01]{5}$/.test(bits)) {
    LABEL_ORDER.forEach((k, i) => {
      labels[k] = bits[i] === '1';
    });
  }
  const pitchRaw = Number(p.get('pit'));
  const appearance: MapAppearance = {
    labels,
    projection: p.get('prj') === 'globe' ? 'globe' : 'mercator',
    terrain: p.get('ter') === '1',
    pitch:
      Number.isFinite(pitchRaw) && pitchRaw >= 0 && pitchRaw <= 85
        ? pitchRaw
        : fallback.appearance?.pitch ?? 0,
    ...(['cities', 'countries', 'none'].includes(p.get('ld') ?? '') ? { labelDensity: p.get('ld') as 'cities' } : {}),
    ...(/^(local|[a-z]{2})$/.test(p.get('lang') ?? '') ? { labelLang: p.get('lang')! } : {}),
    ...(p.get('grid') === '1' ? { grid: true } : {}),
  };

  // ---- camera ----
  // Everything here comes from a URL a stranger can edit, so each field is
  // validated or clamped and falls back to the default rather than reaching
  // MapLibre as NaN.
  const presetParam = p.get('zm');
  const bearingRaw = Number(p.get('brg'));
  const orbitRaw = Number(p.get('orb'));
  const arcRaw = Number(p.get('arc'));
  const bmRaw = p.get('bm');
  const base = fallback.camera ?? DEFAULT_CAMERA;

  const szRaw = p.get('sz');
  const stopZooms: (number | null)[] = szRaw
    ? szRaw.split(STOP_ZOOM_SEP).map((chunk) => {
        if (chunk === STOP_ZOOM_AUTO || chunk === '') return null;
        const n = Number(chunk);
        return Number.isFinite(n) ? clampZoom(n) : null;
      })
    : base.stopZooms;

  const perStop = (key: string, lo: number, hi: number, wrap: boolean, fallbackList?: (number | null)[]) => {
    const raw = p.get(key);
    if (!raw) return fallbackList;
    return raw.split(STOP_ZOOM_SEP).map((chunk) => {
      if (chunk === STOP_ZOOM_AUTO || chunk === '') return null;
      const n = Number(chunk);
      if (!Number.isFinite(n)) return null;
      return wrap ? ((n % 360) + 360) % 360 : Math.min(hi, Math.max(lo, n));
    });
  };
  const stopBearings = perStop('sb', 0, 360, true, base.stopBearings);
  const stopPitches = perStop('sp', 0, 85, false, base.stopPitches);

  const camera: CameraSettings = {
    // An unknown preset id resolves to 'auto' rather than silently framing
    // everything at zoom 5.
    zoomPreset: presetParam ? zoomPreset(presetParam).id : base.zoomPreset,
    arc: p.has('arc') ? clampArc(arcRaw) : base.arc,
    bearingMode: isBearingMode(bmRaw) ? (bmRaw as BearingMode) : base.bearingMode,
    bearing: Number.isFinite(bearingRaw) ? ((bearingRaw % 360) + 360) % 360 : base.bearing,
    orbit: p.has('orb') ? clampOrbit(orbitRaw) : base.orbit,
    easing: easingFromCode(p.get('ez')) ?? base.easing,
    stopZooms,
    ...(stopBearings ? { stopBearings } : {}),
    ...(stopPitches ? { stopPitches } : {}),
    ...(p.get('shot') === 'whole' || p.get('shot') === 'follow' ? { shot: p.get('shot') as 'whole' } : {}),
  };

  const f = p.get('f');
  const format: FormatId =
    f && f in FORMATS ? (f as FormatId) : fallback.format;

  const spd = Number(p.get('spd'));
  const speed = Number.isFinite(spd) && spd > 0.2 && spd <= 4 ? spd : fallback.speed;

  const r = Number(p.get('res'));
  const res = Number.isFinite(r) && r >= 0.25 && r <= 1 ? r : fallback.res;

  return {
    stops,
    appearance,
    camera,
    legModes,
    format,
    styleId: p.get('style') ?? fallback.styleId,
    speed,
    res,
  };
}
