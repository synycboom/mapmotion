import type { StyleSpecification } from 'maplibre-gl';

/**
 * Looks of our own, derived at runtime from OpenFreeMap's Liberty style (OSM
 * data via OpenMapTiles): the same vector tiles, recoloured layer by layer.
 * Each recipe says what colour every kind of layer becomes, plus a few
 * switches for line weights and relief. No new data source is involved, so
 * the credit stays OpenFreeMap and OpenStreetMap.
 */
export interface Recipe {
  name: string;
  land: string;
  water: string;
  waterLine?: string;
  /** Coastline drawn round water areas. */
  coast?: { color: string; width: number };
  green: string;
  sand?: string;
  ice?: string;
  urban: string;
  building: string;
  road: string;
  roadCasing: string;
  majorRoad?: string;
  rail?: string;
  boundary: string;
  boundaryWidth?: number;
  label: string;
  labelHalo: string;
  waterLabel?: string;
  /** Font for place names (must exist on the OpenFreeMap font server). */
  font?: string;
  /** Multiply line widths (roads and borders). */
  lineScale?: number;
  /** The low-zoom shaded-relief raster: keep, tint grey, or hide. */
  relief?: 'keep' | 'grey' | 'hide';
  reliefOpacity?: number;
  /** Raise buildings in 3D. */
  extrude?: boolean;
}

export const RECIPES: Record<string, Recipe> = {
  midnight: {
    name: 'Midnight',
    land: '#141c2b', water: '#060b14', green: '#16261f', urban: '#1a2333', building: '#222c3d',
    road: '#2f3b52', roadCasing: '#141c2b', majorRoad: '#46597a', rail: '#2a3446',
    boundary: '#55688a', label: '#c9d3e3', labelHalo: '#0b111c', waterLabel: '#5d7aa8',
    relief: 'grey', reliefOpacity: 0.25,
  },
  atlas: {
    name: 'Atlas',
    land: '#efe3c8', water: '#9fc3c9', waterLine: '#7aa8b0', green: '#dcdcb0', sand: '#ead7a8', urban: '#e8d6b3', building: '#dcc6a0',
    road: '#f7efdd', roadCasing: '#c9b38c', majorRoad: '#e7b97a', rail: '#a58e6a',
    boundary: '#a0522d', boundaryWidth: 1.4, label: '#4a3a28', labelHalo: '#f4ead3', waterLabel: '#3f6b74',
    font: 'Noto Sans Italic', relief: 'keep', reliefOpacity: 0.5,
    coast: { color: '#6f9aa2', width: 1.2 },
  },
  seachart: {
    name: 'Sea chart',
    land: '#f3ecc7', water: '#bfe0ee', waterLine: '#8cc3dc', green: '#e4e6bf', urban: '#ece3bb', building: '#ddd2a6',
    road: '#ffffff', roadCasing: '#d9cfa2', majorRoad: '#f2d58f',
    boundary: '#b5545c', label: '#3b3a30', labelHalo: '#fbf6e0', waterLabel: '#2f6f93',
    font: 'Noto Sans Italic', relief: 'hide',
    coast: { color: '#2f6f93', width: 1.6 },
  },
  blueprint: {
    name: 'Blueprint',
    land: '#1f4e8c', water: '#173d70', waterLine: '#9cc2ee', green: '#1f4e8c', urban: '#1f4e8c', building: '#2a5d9c',
    road: '#cfe3ff', roadCasing: '#1f4e8c', majorRoad: '#ffffff', rail: '#cfe3ff',
    boundary: '#ffffff', boundaryWidth: 1.2, label: '#ffffff', labelHalo: '#1f4e8c', waterLabel: '#cfe3ff',
    lineScale: 0.7, relief: 'hide', coast: { color: '#e6f0ff', width: 1.3 },
  },
  neon: {
    name: 'Neon',
    land: '#140a2a', water: '#07031a', waterLine: '#00e5ff', green: '#170c30', urban: '#1c0f38', building: '#2a1450',
    road: '#ff2fb3', roadCasing: '#140a2a', majorRoad: '#ff6ad5', rail: '#8a5cff',
    boundary: '#00e5ff', boundaryWidth: 1.4, label: '#ffd6f5', labelHalo: '#3b0a52', waterLabel: '#00e5ff',
    lineScale: 0.8, relief: 'hide', coast: { color: '#00e5ff', width: 1.5 },
  },
  comic: {
    name: 'Comic',
    land: '#fff3b0', water: '#3fa7ff', waterLine: '#111111', green: '#7ed957', sand: '#ffd166', urban: '#ffe08a', building: '#ff8fab',
    road: '#ffffff', roadCasing: '#111111', majorRoad: '#ff5d5d', rail: '#111111',
    boundary: '#111111', boundaryWidth: 2.2, label: '#111111', labelHalo: '#ffffff', waterLabel: '#ffffff',
    font: 'Noto Sans Bold', lineScale: 1.4, relief: 'hide', coast: { color: '#111111', width: 2.4 },
  },
  pastel: {
    name: 'Pastel wash',
    land: '#fbf4ec', water: '#b9d8f2', waterLine: '#a5cbe9', green: '#d6ecd2', sand: '#f7e6c9', urban: '#f6ece1', building: '#efe2d4',
    road: '#ffffff', roadCasing: '#ede0d0', majorRoad: '#f9d9c4',
    boundary: '#d9b8c4', label: '#6b5e66', labelHalo: '#fffaf5', waterLabel: '#6f97c1',
    relief: 'keep', reliefOpacity: 0.35,
  },
  toy: {
    name: 'Toy town',
    land: '#9be15d', water: '#33b5ff', green: '#5cc94a', sand: '#ffe08a', urban: '#b6ec7a', building: '#ff7b54',
    road: '#ffffff', roadCasing: '#6b7a8f', majorRoad: '#ffd23f', rail: '#6b4f3a',
    boundary: '#ffffff', boundaryWidth: 1.6, label: '#1d2b53', labelHalo: '#ffffff', waterLabel: '#ffffff',
    font: 'Noto Sans Bold', lineScale: 1.3, relief: 'hide', extrude: true,
  },
  ink: {
    name: 'Ink sketch',
    land: '#fbfaf6', water: '#fbfaf6', waterLine: '#1c1c1c', green: '#f1f0e9', urban: '#f6f4ee', building: '#e9e6dc',
    road: '#fbfaf6', roadCasing: '#1c1c1c', majorRoad: '#fbfaf6', rail: '#1c1c1c',
    boundary: '#1c1c1c', boundaryWidth: 1.2, label: '#1c1c1c', labelHalo: '#fbfaf6', waterLabel: '#1c1c1c',
    font: 'Noto Sans Italic', relief: 'hide', coast: { color: '#1c1c1c', width: 1.4 },
  },
};

type Layer = StyleSpecification['layers'][number] & { paint?: Record<string, unknown>; layout?: Record<string, unknown> };

/**
 * Scale a line width, whatever form the style wrote it in. Zoom-driven
 * widths can't be wrapped in ['*', k, …] (MapLibre only allows zoom at the
 * top of an interpolate or step), so their output values are scaled instead.
 */
const scaleWidth = (w: unknown, k: number): unknown => {
  if (k === 1 || w === undefined) return w;
  if (typeof w === 'number') return w * k;
  if (Array.isArray(w)) {
    const scaleOut = (v: unknown) => (typeof v === 'number' ? v * k : v);
    if (w[0] === 'interpolate') return [...w.slice(0, 3), ...w.slice(3).map((v, i) => (i % 2 === 1 ? scaleOut(v) : v))];
    if (w[0] === 'step') return [w[0], w[1], scaleOut(w[2]), ...w.slice(3).map((v, i) => (i % 2 === 1 ? scaleOut(v) : v))];
    return w;
  }
  if (w && typeof w === 'object' && Array.isArray((w as { stops?: unknown }).stops)) {
    const o = w as { stops: [number, number][] };
    return { ...o, stops: o.stops.map(([z, v]) => [z, typeof v === 'number' ? v * k : v]) };
  }
  return w;
};

export async function buildDerivedStyle(id: string): Promise<StyleSpecification> {
  const recipe = RECIPES[id];
  if (!recipe) throw new Error(`no recipe ${id}`);
  const res = await fetch('https://tiles.openfreemap.org/styles/liberty');
  if (!res.ok) throw new Error(`liberty fetch failed: ${res.status}`);
  const style = (await res.json()) as StyleSpecification;
  const r = recipe;
  const k = r.lineScale ?? 1;
  const out: Layer[] = [];
  for (const raw of style.layers as Layer[]) {
    const layer = { ...raw, paint: { ...(raw.paint ?? {}) }, layout: { ...(raw.layout ?? {}) } } as Layer;
    const lid = layer.id.toLowerCase();
    const paint = layer.paint!;
    switch (layer.type) {
      case 'background':
        paint['background-color'] = r.land;
        break;
      case 'raster':
        if (r.relief === 'hide') continue;
        paint['raster-opacity'] = r.reliefOpacity ?? 1;
        if (r.relief === 'grey') paint['raster-saturation'] = -1;
        break;
      case 'fill':
        if (lid === 'water') {
          paint['fill-color'] = r.water;
        } else if (lid.includes('ice')) paint['fill-color'] = r.ice ?? r.land;
        else if (lid.includes('sand')) paint['fill-color'] = r.sand ?? r.land;
        else if (lid.includes('park') || lid.includes('wood') || lid.includes('grass') || lid.includes('wetland') || lid.includes('pitch') || lid.includes('cemetery'))
          paint['fill-color'] = r.green;
        else if (lid.includes('building')) paint['fill-color'] = r.building;
        else if (lid.includes('pattern')) continue;
        else paint['fill-color'] = r.urban;
        delete paint['fill-outline-color'];
        delete paint['fill-pattern'];
        break;
      case 'fill-extrusion':
        if (!r.extrude) continue;
        paint['fill-extrusion-color'] = r.building;
        break;
      case 'line': {
        if (lid.includes('waterway')) paint['line-color'] = r.waterLine ?? r.water;
        else if (lid.includes('boundary')) {
          paint['line-color'] = r.boundary;
          paint['line-width'] = scaleWidth(paint['line-width'] ?? 1, r.boundaryWidth ?? 1);
        } else if (lid.includes('rail')) {
          if (!r.rail) continue;
          paint['line-color'] = r.rail;
        } else if (lid.includes('casing')) {
          paint['line-color'] = r.roadCasing;
          paint['line-width'] = scaleWidth(paint['line-width'], k);
        } else if (lid.includes('motorway') || lid.includes('trunk') || lid.includes('primary')) {
          paint['line-color'] = r.majorRoad ?? r.road;
          paint['line-width'] = scaleWidth(paint['line-width'], k);
        } else if (lid.includes('road') || lid.includes('bridge') || lid.includes('tunnel') || lid.includes('aeroway')) {
          paint['line-color'] = r.road;
          paint['line-width'] = scaleWidth(paint['line-width'], k);
        } else if (lid.includes('park')) paint['line-color'] = r.green;
        delete paint['line-pattern'];
        break;
      }
      case 'symbol': {
        if (!layer.layout!['text-field']) {
          // Icons (POI sprites, shields) don't suit a restyled map.
          if (lid.startsWith('poi') || lid.includes('shield')) continue;
          break;
        }
        const water = lid.includes('water');
        paint['text-color'] = water ? r.waterLabel ?? r.label : r.label;
        paint['text-halo-color'] = r.labelHalo;
        paint['text-halo-width'] = 1.4;
        if (lid.startsWith('poi')) continue;
        if (r.font && (lid.startsWith('label') || water)) layer.layout!['text-font'] = [r.font];
        if (lid.includes('shield') || lid.includes('highway-name')) delete layer.layout!['icon-image'];
        break;
      }
    }
    out.push(layer);
    // A coastline: a line along every water polygon, just above it.
    if (lid === 'water' && r.coast) {
      out.push({
        id: 'mm-coast',
        type: 'line',
        source: (layer as { source?: string }).source!,
        'source-layer': (layer as { 'source-layer'?: string })['source-layer'],
        filter: (layer as { filter?: unknown }).filter,
        paint: { 'line-color': r.coast.color, 'line-width': r.coast.width },
      } as Layer);
    }
  }
  style.layers = out as StyleSpecification['layers'];
  style.name = `mapmotion-${id}`;
  return style;
}
