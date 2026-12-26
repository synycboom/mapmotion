import { describe, expect, it } from 'vitest';
import geojsonvt from 'geojson-vt';
import vtpbf from 'vt-pbf';
import { readPolygons } from '../lib/mvt';

function tile() {
  const fc = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { class: 'ocean' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [[-170, -80], [170, -80], [170, 80], [-170, 80], [-170, -80]],
            [[-20, -20], [20, -20], [20, 20], [-20, 20], [-20, -20]],
          ],
        },
      },
      { type: 'Feature', properties: { class: 'road' }, geometry: { type: 'LineString', coordinates: [[0, 0], [10, 10]] } },
    ],
  };
  const index = geojsonvt(fc as never, { maxZoom: 0, buffer: 0 });
  return vtpbf.fromGeojsonVt({ water: index.getTile(0, 0, 0)! }) as Uint8Array;
}

describe('vector tile reader', () => {
  it('reads polygon rings and their class from a named layer', () => {
    const layer = readPolygons(tile(), 'water')!;
    expect(layer.extent).toBe(4096);
    expect(layer.polygons).toHaveLength(1);
    expect(layer.polygons[0]!.props.class).toBe('ocean');
    expect(layer.polygons[0]!.rings).toHaveLength(2);
    for (const [x, y] of layer.polygons[0]!.rings[0]!) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(4096);
    }
  });

  it('returns null for a layer the tile does not have', () => {
    expect(readPolygons(tile(), 'roads')).toBeNull();
  });
});
