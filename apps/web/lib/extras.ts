import type { LngLat, PinAppearance } from '@mapmotion/engine';
import { normalizeColor } from './color';
import type { TravelExtras } from './drawHud';

/**
 * The part of a project that lives beside the trip in a share link: colours,
 * pins, title cards, highlighted regions and notes on the map.
 *
 * It rides in one `x=` parameter as base64url JSON. The trip itself stays in
 * the readable `s=`/`l=` parameters, and anything that can't fit in a link
 * (an uploaded image, which is a data URL of hundreds of kilobytes) is left
 * out rather than producing a link that browsers truncate.
 */

export interface RegionExtra {
  selection: string[];
  groupId?: string;
  label?: string;
  fillColor: string;
  fillOpacity: number;
  enterAt: number;
}

export interface AnnotationExtra {
  kind: string;
  coordinates: LngLat[];
  color: string;
  text: string;
  imageUrl: string;
  fontSize: number;
  sizePx: number;
  widthPx: number;
  fillOpacity: number;
  dashed: boolean;
  enterAt: number;
  exitAt: number | null;
  /** Optional fields added by later features ride along untouched. */
  [key: string]: unknown;
}

export interface ProjectExtras {
  routeColor?: string;
  titleColor?: string;
  titleScrim?: string;
  pin?: PinAppearance;
  title?: string;
  subtitle?: string;
  outro?: boolean;
  regions?: RegionExtra[];
  annotations?: AnnotationExtra[];
  travel?: TravelExtras;
  /** Studio timings per stop and leg, ms; null means "work it out". */
  stopDwells?: (number | null)[];
  legDurations?: (number | null)[];
  /** Per-leg vehicle and line colour, by the stop each leg leaves. */
  legLooks?: ({ v?: string; c?: string } | null)[];
}

const VERSION = 1;
/** Links longer than this start failing in chat apps and some browsers. */
const MAX_IMAGE_URL = 400;

const round = (n: number, d = 5) => Math.round(n * 10 ** d) / 10 ** d;
const linkable = (url: string | undefined) =>
  !!url && /^https:\/\//i.test(url) && url.length <= MAX_IMAGE_URL;

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** Drop whatever is at its default so a plain trip gets no `x=` at all. */
export function encodeExtras(e: ProjectExtras, defaults: { pin: PinAppearance; routeColor: string }): string | null {
  const out: Record<string, unknown> = { v: VERSION };
  if (e.routeColor && e.routeColor !== defaults.routeColor) out.rc = e.routeColor;
  if (e.titleColor) out.tc = e.titleColor;
  if (e.titleScrim) out.ts = e.titleScrim;
  if (e.title) out.t = e.title;
  if (e.subtitle) out.st = e.subtitle;
  if (e.outro) out.o = 1;
  if (e.pin) {
    const p: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(e.pin)) {
      if (k === 'imageUrl') {
        if (linkable(v as string)) p[k] = v;
      } else if (v !== undefined && v !== (defaults.pin as unknown as Record<string, unknown>)[k]) p[k] = v;
    }
    if (Object.keys(p).length) out.p = p;
  }
  if (e.regions?.length) out.r = e.regions;
  if (e.annotations?.length) {
    out.a = e.annotations.map((a) => ({
      ...a,
      coordinates: a.coordinates.map(([x, y]) => [round(x), round(y)]),
      imageUrl: linkable(a.imageUrl) ? a.imageUrl : '',
    }));
  }
  if (e.travel) out.tx = e.travel;
  if (e.stopDwells?.some((d) => d !== null)) out.sd = e.stopDwells.map((d) => (d === null ? null : Math.round(d)));
  if (e.legDurations?.some((d) => d !== null)) out.ld = e.legDurations.map((d) => (d === null ? null : Math.round(d)));
  // Photo vehicles stay out of links (the picture is a data URL).
  const looks = (e.legLooks ?? []).map((l) =>
    l && (l.v || l.c) ? { ...(l.v && !l.v.startsWith('photo:') ? { v: l.v } : {}), ...(l.c ? { c: l.c } : {}) } : null,
  );
  if (looks.some((l) => l && Object.keys(l).length)) out.lk = looks.map((l) => (l && Object.keys(l).length ? l : null));
  if (Object.keys(out).length === 1) return null;
  return toBase64Url(JSON.stringify(out));
}

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : undefined);
const num = (v: unknown, lo: number, hi: number, fb: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb;
const isLngLat = (c: unknown): c is LngLat =>
  Array.isArray(c) && c.length === 2 && c.every((n) => typeof n === 'number' && Number.isFinite(n));

/**
 * Read `x=` back. Anything malformed is dropped field by field — a link that
 * someone hand-edited, or one from a newer version, should still open the
 * trip rather than fail outright.
 */
export function decodeExtras(raw: string | null, defaults: { pin: PinAppearance }): ProjectExtras {
  if (!raw) return {};
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(fromBase64Url(raw));
    if (!o || typeof o !== 'object') return {};
  } catch {
    return {};
  }
  const out: ProjectExtras = {};
  if (typeof o.rc === 'string') out.routeColor = normalizeColor(o.rc, '#e8590c');
  if (typeof o.tc === 'string') out.titleColor = normalizeColor(o.tc, '#ffffff');
  if (typeof o.ts === 'string') out.titleScrim = normalizeColor(o.ts, '#060c168c');
  if (str(o.t)) out.title = str(o.t);
  if (str(o.st)) out.subtitle = str(o.st);
  if (o.o) out.outro = true;
  if (o.p && typeof o.p === 'object') {
    const p = o.p as Record<string, unknown>;
    out.pin = {
      ...defaults.pin,
      ...(typeof p.style === 'string' ? { style: p.style as PinAppearance['style'] } : {}),
      ...(typeof p.color === 'string' ? { color: normalizeColor(p.color, defaults.pin.color) } : {}),
      ...(typeof p.size === 'number' ? { size: num(p.size, 0.4, 3, 1) } : {}),
      ...(typeof p.showLabel === 'boolean' ? { showLabel: p.showLabel } : {}),
      ...(str(p.emoji, 8) ? { emoji: str(p.emoji, 8) } : {}),
      ...(linkable(p.imageUrl as string) ? { imageUrl: p.imageUrl as string } : {}),
      ...(typeof p.labelSize === 'number' ? { labelSize: num(p.labelSize, 0.6, 2.5, 1) } : {}),
      ...(typeof p.labelColor === 'string' ? { labelColor: normalizeColor(p.labelColor, '#ffffff') } : {}),
      ...(p.labelFont === 'bold' || p.labelFont === 'italic' ? { labelFont: p.labelFont } : {}),
    };
  }
  if (Array.isArray(o.r)) {
    out.regions = o.r
      .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && Array.isArray((r as { selection?: unknown }).selection))
      .slice(0, 40)
      .map((r) => ({
        selection: (r.selection as unknown[]).filter((s): s is string => typeof s === 'string').slice(0, 300),
        ...(str(r.groupId, 40) ? { groupId: str(r.groupId, 40) } : {}),
        ...(str(r.label, 80) ? { label: str(r.label, 80) } : {}),
        fillColor: normalizeColor(str(r.fillColor), '#e8590c'),
        fillOpacity: num(r.fillOpacity, 0, 1, 0.35),
        enterAt: num(r.enterAt, 0, 1, 0),
      }));
  }
  if (Array.isArray(o.a)) {
    out.annotations = o.a
      .filter((a): a is Record<string, unknown> => !!a && typeof a === 'object' && typeof (a as { kind?: unknown }).kind === 'string')
      .slice(0, 60)
      .map((a) => ({
        ...a,
        kind: a.kind as string,
        coordinates: Array.isArray(a.coordinates) ? (a.coordinates as unknown[]).filter(isLngLat).slice(0, 2000) : [],
        color: normalizeColor(str(a.color), '#e8590c'),
        text: str(a.text, 500) ?? '',
        imageUrl: linkable(a.imageUrl as string) ? (a.imageUrl as string) : '',
        fontSize: num(a.fontSize, 6, 200, 28),
        sizePx: num(a.sizePx, 4, 2000, 120),
        widthPx: num(a.widthPx, 0.5, 40, 3),
        fillOpacity: num(a.fillOpacity, 0, 1, 0.15),
        dashed: a.dashed === true,
        enterAt: num(a.enterAt, 0, 1, 0),
        exitAt: a.exitAt === null || a.exitAt === undefined ? null : num(a.exitAt, 0, 1, 1),
        ...(typeof a.rotation === 'number' ? { rotation: num(a.rotation, -360, 360, 0) } : {}),
        ...(typeof a.fillColor === 'string' ? { fillColor: normalizeColor(a.fillColor, '#e8590c') } : {}),
        ...(a.closed === true ? { closed: true } : {}),
      }));
  }
  const times = (v: unknown) =>
    Array.isArray(v) ? v.slice(0, 200).map((d) => (typeof d === 'number' && d > 0 ? Math.min(600000, d) : null)) : undefined;
  if (times(o.sd)) out.stopDwells = times(o.sd);
  if (times(o.ld)) out.legDurations = times(o.ld);
  if (Array.isArray(o.lk)) {
    out.legLooks = o.lk.slice(0, 200).map((l) => {
      if (!l || typeof l !== 'object') return null;
      const r = l as Record<string, unknown>;
      const v = str(r.v, 40);
      return {
        ...(v && !v.startsWith('photo:') ? { v } : {}),
        ...(typeof r.c === 'string' ? { c: normalizeColor(r.c, '#e8590c') } : {}),
      };
    });
  }
  if (o.tx && typeof o.tx === 'object') {
    const t = o.tx as Record<string, unknown>;
    const corner = ['tl', 'tr', 'bl', 'br'].includes(t.counterCorner as string) ? (t.counterCorner as TravelExtras['counterCorner']) : 'tl';
    out.travel = {
      counter: t.counter === true,
      counterCorner: corner,
      units: t.units === 'mi' ? 'mi' : 'km',
      popLabels: t.popLabels === true,
      vehicle: t.vehicle !== false,
      vehicleSize: num(t.vehicleSize, 0.6, 2, 1),
      ...(t.vehicle3d === true ? { vehicle3d: true } : {}),
      ...(t.noMark === true ? { noMark: true } : {}),
      ...(t.clouds === true ? { clouds: true } : {}),
      ...(t.flightShadow === true ? { flightShadow: true } : {}),
      ...(typeof t.holdEnd === 'number' ? { holdEnd: num(t.holdEnd, 0, 10, 0) } : {}),
      ...(t.recap === true ? { recap: true } : {}),
      ...(typeof t.recapLightUp === 'boolean' ? { recapLightUp: t.recapLightUp } : {}),
      ...(t.recapPalette === 'single' || t.recapPalette === 'pastel' ? { recapPalette: t.recapPalette } : {}),
      ...(typeof t.recapCard === 'boolean' ? { recapCard: t.recapCard } : {}),
      ...(t.recapBoard === true ? { recapBoard: true } : {}),
      ...(typeof t.recapKm === 'number' ? { recapKm: num(t.recapKm, 0, 1e7, 0) } : {}),
      ...(typeof t.recapCountries === 'number' ? { recapCountries: num(t.recapCountries, 0, 300, 0) } : {}),
      ...(typeof t.recapFlights === 'number' ? { recapFlights: num(t.recapFlights, 0, 10000, 0) } : {}),
      ...(typeof t.recapPlaces === 'number' ? { recapPlaces: num(t.recapPlaces, 0, 10000, 0) } : {}),
    };
  }
  return out;
}
