import { distanceMeters, type LngLat, type PlaceHit } from '@mapmotion/engine';

/** "13.7563, 100.5018" — lat first, the way people read coordinates. */
export function formatCoordinate([lng, lat]: LngLat): string {
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

/**
 * A name for a point on the map, from the bundled city index (no upstream
 * call). The city's own name when the point is in or next to it, "Near …"
 * further out, and the coordinate itself out at sea or in the wilderness.
 */
export async function nameForPoint(coordinate: LngLat): Promise<{ name: string; country: string }> {
  try {
    const res = await fetch(`/api/geocode?near=${coordinate[1]},${coordinate[0]}`);
    const json = (await res.json()) as { results?: PlaceHit[] };
    const hit = json.results?.[0];
    if (hit) {
      const km = distanceMeters(coordinate, hit.coordinate) / 1000;
      return { name: km <= 15 ? hit.name : `Near ${hit.name}`, country: hit.country };
    }
  } catch {
    // Offline or blocked: the coordinate still makes a usable stop.
  }
  return { name: formatCoordinate(coordinate), country: '' };
}
