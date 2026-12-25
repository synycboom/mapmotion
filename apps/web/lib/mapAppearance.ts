import type { Map as MLMap } from 'maplibre-gl';

/**
 * Map appearance controls — label layers, projection, and terrain.
 *
 * These are the cheapest thing that makes an animated map look professional.
 * A clean map with only the labels you want beats a busy one with a nicer
 * basemap, and it's the difference between "screenshot of a map" and
 * "designed graphic". Mapimator exposes exactly this and it's one of the
 * better parts of their UI.
 */

export type LabelCategory = 'places' | 'countries' | 'roads' | 'water' | 'pois';

export interface LabelVisibility {
  places: boolean;
  countries: boolean;
  roads: boolean;
  water: boolean;
  pois: boolean;
}

export const ALL_LABELS_ON: LabelVisibility = {
  places: true,
  countries: true,
  roads: true,
  water: true,
  pois: true,
};

export const LABEL_CATEGORIES: Array<{ id: LabelCategory; label: string }> = [
  { id: 'countries', label: 'Countries' },
  { id: 'places', label: 'Cities & towns' },
  { id: 'roads', label: 'Roads' },
  { id: 'water', label: 'Water' },
  { id: 'pois', label: 'Points of interest' },
];

/**
 * Classify a style layer into a label category.
 *
 * There is no standard for layer naming across basemap styles, so this is
 * heuristic over the conventions OpenMapTiles-derived styles (OpenFreeMap's
 * Liberty/Bright/Positron, and ours) actually use. Anything unrecognised is
 * deliberately left alone rather than guessed at — hiding a layer the user
 * didn't ask about is worse than missing one.
 */
export function classifyLabelLayer(
  layerId: string,
  isSymbolWithText: boolean,
): LabelCategory | null {
  if (!isSymbolWithText) return null;
  const id = layerId.toLowerCase();

  // Our own overlays must never be touched by a basemap control.
  if (id.startsWith('marker-') || id.startsWith('route-') || id.startsWith('mm-')) {
    return null;
  }

  if (id.includes('country') || id.includes('continent')) return 'countries';
  if (
    id.includes('water') ||
    id.includes('ocean') ||
    id.includes('marine') ||
    id.includes('lake') ||
    id.includes('river')
  ) {
    return 'water';
  }
  if (
    id.includes('road') ||
    id.includes('highway') ||
    id.includes('street') ||
    id.includes('motorway') ||
    id.includes('shield') ||
    id.includes('junction')
  ) {
    return 'roads';
  }
  if (
    id.includes('poi') ||
    id.includes('amenity') ||
    id.includes('building') ||
    id.includes('transit') ||
    id.includes('station') ||
    id.includes('airport') ||
    id.includes('aerodrome')
  ) {
    return 'pois';
  }
  if (
    id.includes('place') ||
    id.includes('city') ||
    id.includes('town') ||
    id.includes('village') ||
    id.includes('state') ||
    id.includes('suburb') ||
    id.includes('neighbourhood') ||
    id.includes('neighborhood') ||
    id.includes('label')
  ) {
    return 'places';
  }
  return null;
}

/** Apply label visibility to every classifiable layer in the current style. */
export function applyLabelVisibility(map: MLMap, vis: LabelVisibility): void {
  const style = map.getStyle();
  if (!style?.layers) return;

  for (const layer of style.layers) {
    if (layer.type !== 'symbol') continue;
    const hasText = Boolean(
      (layer as { layout?: Record<string, unknown> }).layout?.['text-field'],
    );
    const category = classifyLabelLayer(layer.id, hasText);
    if (!category) continue;
    if (!map.getLayer(layer.id)) continue;
    map.setLayoutProperty(
      layer.id,
      'visibility',
      vis[category] ? 'visible' : 'none',
    );
  }
}

/** Count how many layers each category controls — used to grey out no-ops. */
export function countLabelLayers(map: MLMap): Record<LabelCategory, number> {
  const counts: Record<LabelCategory, number> = {
    places: 0,
    countries: 0,
    roads: 0,
    water: 0,
    pois: 0,
  };
  const style = map.getStyle();
  for (const layer of style?.layers ?? []) {
    if (layer.type !== 'symbol') continue;
    const hasText = Boolean(
      (layer as { layout?: Record<string, unknown> }).layout?.['text-field'],
    );
    const c = classifyLabelLayer(layer.id, hasText);
    if (c) counts[c] += 1;
  }
  return counts;
}

export type Projection = 'mercator' | 'globe';

/**
 * Switch projection. MapLibre added globe in v5; guard so a version without
 * it degrades to flat rather than throwing mid-render.
 */
export function applyProjection(map: MLMap, projection: Projection): boolean {
  const setter = (map as unknown as {
    setProjection?: (p: { type: string }) => void;
  }).setProjection;
  if (typeof setter !== 'function') return false;
  try {
    setter.call(map, { type: projection });
    return true;
  } catch {
    return false;
  }
}

const TERRAIN_SOURCE = 'mm-terrain-dem';
// Free AWS Open Data elevation tiles (ex-Mapzen). Same source PamPam uses
// for their hillshading — no key, no rate limit, permissive licence.
const TERRAIN_TILES =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

/**
 * Toggle 3D terrain. Adds its own DEM source rather than reusing a style's,
 * so it works identically on every basemap.
 */
export function applyTerrain(map: MLMap, enabled: boolean, exaggeration = 1.2): void {
  try {
    if (!enabled) {
      map.setTerrain(null);
      return;
    }
    if (!map.getSource(TERRAIN_SOURCE)) {
      map.addSource(TERRAIN_SOURCE, {
        type: 'raster-dem',
        encoding: 'terrarium',
        tiles: [TERRAIN_TILES],
        tileSize: 256,
        maxzoom: 13,
        attribution: 'Terrain: Mapzen/AWS Open Data',
      });
    }
    map.setTerrain({ source: TERRAIN_SOURCE, exaggeration });
  } catch {
    // Terrain is decorative; never let it break the editor.
  }
}

// ---------------------------------------------------------------------------
// Place-name density and label language
// ---------------------------------------------------------------------------

export type LabelDensity = 'all' | 'cities' | 'countries' | 'none';
export const LABEL_DENSITIES: { id: LabelDensity; label: string }[] = [
  { id: 'all', label: 'Every town' },
  { id: 'cities', label: 'Major cities' },
  { id: 'countries', label: 'Countries only' },
  { id: 'none', label: 'No names' },
];

/** Which density tier a place-name layer belongs to, from its id. */
function placeTier(id: string): 'country' | 'city' | 'town' | null {
  const s = id.toLowerCase();
  if (s.includes('country') || s.includes('continent')) return 'country';
  if (s.includes('city') || s.includes('capital') || s.includes('state')) return 'city';
  if (s.includes('town') || s.includes('village') || s.includes('suburb') || s.includes('hamlet') || s.includes('neighbourhood') || s.includes('label_other') || s.includes('place')) return 'town';
  return null;
}

/**
 * Thin the place names out after the per-category switches have run: the
 * density can only hide more, never bring back a category switched off.
 */
export function applyLabelDensity(map: MLMap, density: LabelDensity | undefined): void {
  if (!density || density === 'all') return;
  const style = map.getStyle();
  for (const layer of style?.layers ?? []) {
    if (layer.type !== 'symbol') continue;
    const hasText = Boolean((layer as { layout?: Record<string, unknown> }).layout?.['text-field']);
    const cat = classifyLabelLayer(layer.id, hasText);
    if (cat !== 'places' && cat !== 'countries') continue;
    const tier = placeTier(layer.id);
    const keep =
      density === 'cities' ? tier === 'country' || tier === 'city' : density === 'countries' ? tier === 'country' : false;
    if (!keep && map.getLayer(layer.id)) map.setLayoutProperty(layer.id, 'visibility', 'none');
  }
}

export const LABEL_LANGUAGES: { id: string; label: string }[] = [
  { id: 'default', label: 'Map default' },
  { id: 'local', label: 'Local names' },
  { id: 'en', label: 'English' },
  { id: 'th', label: 'ไทย' },
  { id: 'es', label: 'Español' },
  { id: 'fr', label: 'Français' },
  { id: 'de', label: 'Deutsch' },
  { id: 'pt', label: 'Português' },
  { id: 'id', label: 'Bahasa Indonesia' },
  { id: 'uk', label: 'Українська' },
  { id: 'ja', label: '日本語' },
  { id: 'zh', label: '中文' },
  { id: 'ko', label: '한국어' },
];

const ORIGINAL_TEXT = new WeakMap<object, Map<string, unknown>>();

function usesName(expr: unknown): boolean {
  return JSON.stringify(expr ?? '').includes('"name');
}

/**
 * Show names in one language where the map data has them (OpenMapTiles
 * carries name:xx), falling back to the Latin name and then the local one.
 * 'default' puts the style's own expression back.
 */
export function applyLabelLanguage(map: MLMap, lang: string | undefined): void {
  const style = map.getStyle();
  if (!style?.layers) return;
  const key = map as unknown as object;
  let originals = ORIGINAL_TEXT.get(key);
  // A new style (setStyle) starts a fresh record of what it shipped with.
  const styleKey = `${style.name ?? ''}|${style.layers.length}`;
  if (!originals || originals.get('__style') !== styleKey) {
    originals = new Map([['__style', styleKey]]);
    ORIGINAL_TEXT.set(key, originals);
  }
  for (const layer of style.layers) {
    if (layer.type !== 'symbol') continue;
    const text = (layer as { layout?: Record<string, unknown> }).layout?.['text-field'];
    if (!text || layer.id.startsWith('mm-') || layer.id.startsWith('marker-') || layer.id.startsWith('route-')) continue;
    if (!originals.has(layer.id)) {
      if (!usesName(text)) continue;
      originals.set(layer.id, text);
    }
    const original = originals.get(layer.id);
    const next =
      !lang || lang === 'default'
        ? original
        : lang === 'local'
          ? ['get', 'name']
          : ['coalesce', ['get', `name:${lang}`], ['get', 'name:latin'], ['get', 'name']];
    try {
      map.setLayoutProperty(layer.id, 'text-field', next as never);
    } catch {
      /* a layer the style removed meanwhile */
    }
  }
}

// ---------------------------------------------------------------------------
// Latitude and longitude grid
// ---------------------------------------------------------------------------

const GRID_ID = 'mm-graticule';

function graticule(step: number) {
  const lines: [number, number][][] = [];
  for (let lng = -180; lng <= 180; lng += step) {
    const l: [number, number][] = [];
    for (let lat = -80; lat <= 80; lat += 2) l.push([lng, lat]);
    lines.push(l);
  }
  for (let lat = -80; lat <= 80; lat += step) {
    const l: [number, number][] = [];
    for (let lng = -180; lng <= 180; lng += 2) l.push([lng, lat]);
    lines.push(l);
  }
  return { type: 'FeatureCollection' as const, features: lines.map((coordinates) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates } })) };
}

/** A faint 10° grid under our own layers. */
export function applyGrid(map: MLMap, on: boolean | undefined): void {
  const has = !!map.getLayer(GRID_ID);
  if (!on) {
    if (has) map.removeLayer(GRID_ID);
    if (map.getSource(GRID_ID)) map.removeSource(GRID_ID);
    return;
  }
  if (has) return;
  if (!map.getSource(GRID_ID)) map.addSource(GRID_ID, { type: 'geojson', data: graticule(10) });
  // Under the first of our own layers, so routes and pins stay on top.
  const ours = map.getStyle().layers?.find((l) => l.id.startsWith('route-') || l.id.startsWith('marker-') || l.id.startsWith('region-'))?.id;
  map.addLayer(
    {
      id: GRID_ID,
      type: 'line',
      source: GRID_ID,
      paint: { 'line-color': 'rgba(40,60,90,0.35)', 'line-width': 0.8, 'line-dasharray': [3, 2] },
    },
    ours,
  );
}
