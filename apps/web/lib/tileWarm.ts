import { sceneAt, type Project } from '@mapmotion/engine';

/**
 * Fetches, ahead of playback, the map tiles the fly-through will show.
 *
 * The preview plays in real time and never waits for tiles, so on a first
 * play the camera reaches each place before its tiles arrive and the map
 * shows its bare background: the white flashes. Warming fetches the same
 * tile URLs MapLibre will ask for, at the zooms and places the camera passes,
 * so the browser's HTTP cache answers MapLibre at once. Export already waits
 * for tiles on every frame and gains nothing but speed.
 */

/** A tile source as MapLibre holds it after the style loads. */
export interface WarmSource {
  tiles: string[];
  tileSize: number;
  minzoom: number;
  maxzoom: number;
}

const SAMPLE_MS = 250;
const MAX_TILES = 700;
const CONCURRENCY = 6;

/** Tile x, y at zoom z for a longitude and latitude (Web Mercator). */
function tileXY(lng: number, lat: number, z: number): [number, number] {
  const n = 2 ** z;
  const x = ((((lng + 180) / 360) % 1) + 1) % 1 * n;
  const s = Math.sin((Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return [x, y];
}

/**
 * The tile URLs the camera passes over, nearest-first in time and capped.
 *
 * :param project: The compiled trip.
 * :param sources: The style's tile sources.
 * :param size: The map's size in CSS pixels.
 * :return: Unique URLs, in the order playback first needs them.
 */
export function tilesForPlayback(project: Project, sources: WarmSource[], size: [number, number]): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  const total = project.format.durationMs;
  for (let t = 0; t <= total && urls.length < MAX_TILES; t += SAMPLE_MS) {
    const cam = sceneAt(project, t).camera;
    for (const src of sources) {
      const template = src.tiles[0];
      if (!template) continue;
      // MapLibre picks the tile zoom so a tile covers tileSize screen pixels.
      const z = Math.max(src.minzoom, Math.min(src.maxzoom, Math.floor(cam.zoom + Math.log2(512 / src.tileSize))));
      const n = 2 ** z;
      const [cx, cy] = tileXY(cam.center[0], cam.center[1], z);
      // Half the view in tiles at this zoom, with one tile of margin for
      // pitch and rotation.
      const scale = 2 ** (cam.zoom - z) * src.tileSize;
      const hx = Math.ceil(size[0] / 2 / scale) + 1;
      const hy = Math.ceil(size[1] / 2 / scale) + 1;
      for (let dy = -hy; dy <= hy; dy++) {
        const y = Math.floor(cy) + dy;
        if (y < 0 || y >= n) continue;
        for (let dx = -hx; dx <= hx; dx++) {
          const x = (((Math.floor(cx) + dx) % n) + n) % n;
          const url = template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
          if (seen.has(url)) continue;
          seen.add(url);
          urls.push(url);
          if (urls.length >= MAX_TILES) return urls;
        }
      }
    }
  }
  return urls;
}

/**
 * Fetch the URLs a few at a time so the browser caches them. Stops early when
 * `signal` aborts. Failures are ignored: MapLibre will ask again.
 */
export async function warmTiles(urls: string[], signal: AbortSignal): Promise<number> {
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (!signal.aborted && next < urls.length) {
      const url = urls[next++]!;
      try {
        const res = await fetch(url, { signal, credentials: 'same-origin' });
        await res.arrayBuffer();
        done++;
      } catch {
        // Aborted or offline; MapLibre retries on its own.
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return done;
}

/** The tile sources of a loaded MapLibre map that warming can use. */
export function warmSources(map: { getStyle(): { sources?: Record<string, unknown> } | undefined; getSource(id: string): unknown }): WarmSource[] {
  const out: WarmSource[] = [];
  const style = map.getStyle();
  for (const id of Object.keys(style?.sources ?? {})) {
    const src = map.getSource(id) as Partial<WarmSource> & { type?: string } | undefined;
    if (!src || !Array.isArray(src.tiles) || !src.tiles.length) continue;
    if (src.type !== 'vector' && src.type !== 'raster' && src.type !== 'raster-dem') continue;
    // Only http(s) tiles can be warmed; pmtiles or local protocols cannot.
    if (!/^https?:\/\//.test(src.tiles[0]!)) continue;
    out.push({
      tiles: src.tiles,
      tileSize: src.tileSize ?? 512,
      minzoom: src.minzoom ?? 0,
      maxzoom: src.maxzoom ?? 14,
    });
  }
  return out;
}
