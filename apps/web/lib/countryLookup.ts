import type { LngLat } from '@mapmotion/engine';
import type { CountryCollection } from './countries';

type Ring = number[][];
interface Entry {
  a3: string;
  a2: string;
  bbox: [number, number, number, number];
  polys: Ring[][];
}

let built: { src: CountryCollection; entries: Entry[] } | null = null;

function index(src: CountryCollection): Entry[] {
  if (built?.src === src) return built.entries;
  const entries: Entry[] = src.features.map((f) => {
    const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as Ring[][];
    let minX = 180, minY = 90, maxX = -180, maxY = -90;
    for (const p of polys) for (const [x, y] of p[0]!) {
      if (x! < minX) minX = x!;
      if (x! > maxX) maxX = x!;
      if (y! < minY) minY = y!;
      if (y! > maxY) maxY = y!;
    }
    return { a3: f.properties.a3, a2: f.properties.a2, bbox: [minX, minY, maxX, maxY], polys };
  });
  built = { src, entries };
  return entries;
}

function inRing(x: number, y: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]![0]!, yi = ring[i]![1]!, xj = ring[j]![0]!, yj = ring[j]![1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The country a point is in (ISO alpha-3), or null at sea. */
export function makeCountryLookup(src: CountryCollection): (ll: LngLat) => string | null {
  const entries = index(src);
  return ([lng, lat]) => {
    const x = ((((lng + 180) % 360) + 360) % 360) - 180;
    for (const e of entries) {
      const [a, b, c, d] = e.bbox;
      if (x < a || x > c || lat < b || lat > d) continue;
      for (const p of e.polys) {
        if (!inRing(x, lat, p[0]!)) continue;
        if (p.slice(1).some((hole) => inRing(x, lat, hole))) continue;
        return e.a3;
      }
    }
    return null;
  };
}

/** alpha-3 to alpha-2, for flags. */
export function alpha2(src: CountryCollection, a3: string): string {
  return src.features.find((f) => f.properties.a3 === a3)?.properties.a2 ?? '';
}
