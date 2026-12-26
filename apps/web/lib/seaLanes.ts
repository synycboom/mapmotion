/**
 * Sea lanes for ferry legs, built in the browser.
 *
 * The map's own vector tiles already know where the water is, so this fetches
 * a handful of them around the two ports, paints their 'water' polygons into
 * a grid and lets the engine find a boat-like path across it. No sea-routing
 * service is involved; a miss (ports on different seas, the tile server down)
 * returns null and the leg falls back to its arc, as every routed leg does.
 */
import {
  fillRings,
  planSeaGrid,
  seaRouteOnGrid,
  type LngLat,
  type SeaPlan,
  type WaterGrid,
} from '@mapmotion/engine';
import { readPolygons } from './mvt';

const TILEJSON = 'https://tiles.openfreemap.org/planet';
let template: Promise<string | null> | null = null;

function tileTemplate(fetcher: typeof fetch): Promise<string | null> {
  template ??= fetcher(TILEJSON)
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { tiles?: string[] } | null) => j?.tiles?.[0] ?? null)
    .catch(() => {
      template = null;
      return null;
    });
  return template;
}

/** Paint the plan's tiles into a water grid. */
export async function waterGrid(plan: SeaPlan, fetcher: typeof fetch = fetch): Promise<WaterGrid | null> {
  const url = await tileTemplate(fetcher);
  if (!url) return null;
  const grid: WaterGrid = {
    width: plan.width,
    height: plan.height,
    water: new Uint8Array(plan.width * plan.height),
  };
  const n = 2 ** plan.zoom;
  const results = await Promise.all(
    plan.tiles.map(async (t) => {
      try {
        const res = await fetcher(url.replace('{z}', String(t.z)).replace('{x}', String(t.x)).replace('{y}', String(t.y)));
        if (!res.ok) return false;
        const layer = readPolygons(new Uint8Array(await res.arrayBuffer()), 'water');
        // Tile to grid: world = (tile + u/extent)/n, cell = (world - box)/cell.
        const toCell = (tx: number, ty: number, u: number, v: number, ext: number): [number, number] => [
          ((tx + u / ext) / n - plan.box[0]) / plan.cell,
          ((ty + v / ext) / n - plan.box[1]) / plan.cell,
        ];
        const clip: [number, number, number, number] = [
          Math.floor(((t.wx / n) - plan.box[0]) / plan.cell),
          Math.floor(((t.y / n) - plan.box[1]) / plan.cell),
          Math.ceil((((t.wx + 1) / n) - plan.box[0]) / plan.cell),
          Math.ceil((((t.y + 1) / n) - plan.box[1]) / plan.cell),
        ];
        if (!layer) return true; // an all-land tile has no water layer
        for (const poly of layer.polygons) {
          if (poly.props.class === 'swimming_pool') continue;
          fillRings(
            grid,
            poly.rings.map((ring) => ring.map(([u, v]) => toCell(t.wx, t.y, u, v, layer.extent))),
            clip,
          );
        }
        return true;
      } catch {
        return false;
      }
    }),
  );
  if (results.some((ok) => !ok)) return null;
  return grid;
}

const cache = new Map<string, Promise<LngLat[] | null>>();

/** A sea path between two ports, or null to use the arc. */
export function seaRoute(a: LngLat, b: LngLat, fetcher: typeof fetch = fetch): Promise<LngLat[] | null> {
  const key = `${a[0].toFixed(4)},${a[1].toFixed(4)}>${b[0].toFixed(4)},${b[1].toFixed(4)}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = (async () => {
      // A tight box first; if the sea way round leaves it, a wider one.
      for (const margin of [0.35, 1.2]) {
        const plan = planSeaGrid(a, b, margin);
        if (!plan) return null;
        const grid = await waterGrid(plan, fetcher);
        if (!grid) return null;
        const route = seaRouteOnGrid(plan, grid, a, b);
        if (route) return route;
      }
      return null;
    })();
    cache.set(key, hit);
    hit.then((r) => {
      if (!r) cache.delete(key);
    }, () => cache.delete(key));
  }
  return hit;
}
