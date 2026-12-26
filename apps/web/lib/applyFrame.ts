import type { Map as MLMap } from 'maplibre-gl';
import {
  cumulativeDistances,
  sliceLine,
  type FrameState,
  type Project,
} from '@mapmotion/engine';
import { ensureMarkerImages, ensureVehicleIcons, vehicleImageId } from './vehicleIcons';
import { drawModel, hasModel, MODEL_PX } from './vehicle3d';
import { countriesIfLoaded, loadCountries } from './countries';
import {
  ANNOTATION_SOURCES,
  annotationImageId,
  annotationLayers,
  buildAnnotationGeometry,
} from './annotationLayers';
import { DEFAULT_PIN } from '@mapmotion/engine';

/** Prefix for every user-supplied marker image, so stale ones can be swept. */
export const MARKER_IMAGE_PREFIX = 'mm-pinimg-';

/**
 * Image id for a marker's own picture.
 *
 * The URL is folded into the id, not just the marker id. Marker ids are
 * positional (`marker-0`, `marker-1`), so importing a second folder of photos
 * reuses them — and an id-only key plus the `hasImage` guard would show the
 * PREVIOUS trip's photograph on the new trip's first stop.
 */
export function markerImageId(markerId: string, url?: string): string {
  return `${MARKER_IMAGE_PREFIX}${markerId}-${hash(url ?? '')}`;
}

/** FNV-1a, 32-bit. Only needs to separate different images, not resist attack. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * Applies a FrameState to a MapLibre map. Uses jumpTo (never easeTo) so the
 * engine owns ALL interpolation — this is what makes preview and export
 * pixel-identical.
 */
export interface MarkerTheme {
  font: string;
  textColor: string;
  haloColor: string;
}

const DEFAULT_THEME: MarkerTheme = {
  font: 'Noto Sans Regular',
  textColor: '#ffffff',
  haloColor: '#0e1726',
};

export class FrameApplier {
  private cumulative = new Map<string, number[]>();

  constructor(
    private map: MLMap,
    private project: Project,
  ) {
    for (const r of project.routes) {
      this.cumulative.set(r.id, cumulativeDistances(r.coordinates));
    }
  }

  /** Every layer/source id this applier owns, for clean teardown. */
  private ownedLayers: string[] = [];
  /** Last view each 3D vehicle was drawn at, to skip redrawing a still one. */
  private modelKeys = new Map<string, string>();
  private modelCanvas: HTMLCanvasElement | null = null;

  /** Draw a route's 3D vehicle for this heading and tilt, if they changed. */
  private drawModelFor(routeId: string, icon: string, color: string, heading: number, pitch: number): void {
    const h = ((Math.round(heading) % 360) + 360) % 360;
    const p = Math.round(pitch);
    const key = `${icon}|${color}|${h}|${p}`;
    const img = modelImageId(routeId);
    if (this.modelKeys.get(routeId) === key || !this.map.hasImage(img)) return;
    this.modelCanvas ??= Object.assign(document.createElement('canvas'), { width: MODEL_PX, height: MODEL_PX });
    const ctx = this.modelCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || !drawModel(ctx, icon, color, { heading: h, pitch: p })) return;
    this.map.updateImage(img, ctx.getImageData(0, 0, MODEL_PX, MODEL_PX));
    this.modelKeys.set(routeId, key);
  }
  private ownedSources: string[] = [];

  /**
   * Remove everything Mapmotion owns from the map, by naming convention.
   *
   * Sweeping by prefix rather than by this instance's own list is deliberate:
   * a new FrameApplier is constructed on every project change, so its list
   * starts empty and it would have no idea about the *previous* applier's
   * layers. When a trip shrinks from 3 stops to 2, `route-route-2` has no
   * counterpart in the new project and would otherwise be orphaned on the map
   * forever — invisible, but accumulating, and enough to make code that looks
   * up "the route source" find the wrong one.
   */
  private teardown(): void {
    const map = this.map;
    const style = map.getStyle();
    if (!style) return;

    for (const layer of style.layers ?? []) {
      if (isOwnedLayer(layer.id) && map.getLayer(layer.id)) {
        map.removeLayer(layer.id);
      }
    }
    for (const id of Object.keys(style.sources ?? {})) {
      if (isOwnedSource(id) && map.getSource(id)) {
        map.removeSource(id);
      }
    }
    this.ownedLayers = [];
    this.ownedSources = [];
  }

  /** Track ids as we add them so teardown knows what to clean up. */
  private addSource(id: string, spec: Parameters<MLMap['addSource']>[1]): void {
    if (this.map.getSource(id)) {
      // Left over from an earlier applier on this same style.
      const stale = this.map.getStyle()?.layers.filter(
        (l) => (l as { source?: string }).source === id,
      );
      for (const l of stale ?? []) if (this.map.getLayer(l.id)) this.map.removeLayer(l.id);
      this.map.removeSource(id);
    }
    this.map.addSource(id, spec);
    this.ownedSources.push(id);
  }

  /** `beneath` inserts before an existing layer, for z-ordering. */
  private addLayer(spec: Parameters<MLMap['addLayer']>[0], beneath?: string): void {
    if (this.map.getLayer(spec.id)) this.map.removeLayer(spec.id);
    this.map.addLayer(spec, beneath && this.map.getLayer(beneath) ? beneath : undefined);
    this.ownedLayers.push(spec.id);
  }

  /**
   * Add route/marker sources+layers. Call after every style load —
   * `setStyle` wipes all custom sources/layers, so the editor re-installs
   * on each style switch. Safe to call repeatedly.
   */
  /**
   * Every icon+colour this project's vehicles need.
   * Await `ensureIcons()` before rendering frames that must be complete —
   * an icon arriving late would produce an export frame with no vehicle.
   */
  vehiclePairs(): Array<{ icon: string; color: string }> {
    const pairs = this.project.routes
      .filter((r) => r.vehicle)
      .map((r) => ({ icon: r.vehicle!.icon, color: r.vehicle!.color }));
    // Pin and marker styles use the same rasterisation path as vehicles.
    for (const m of this.project.markers) {
      const pin = m.pin;
      if (pin?.style === 'pin') pairs.push({ icon: 'pinshape', color: pin.color });
      if (pin?.style === 'marker') pairs.push({ icon: 'markershape', color: pin.color });
    }
    return pairs;
  }

  /**
   * Country fills, one layer pair per region track.
   *
   * All tracks share a single source holding every country and filter it by
   * code, because the geometry is ~190KB and duplicating it per highlight
   * would cost that again for each one.
   *
   * Inserted UNDER the first symbol layer so place labels stay legible on top
   * of a fill — a highlight that buries every city name is worse than none.
   */
  private installRegions(): void {
    const regions = this.project.regions ?? [];
    if (regions.length === 0) return;

    const data = countriesIfLoaded();
    if (!data) {
      // Not downloaded yet. Kick it off; ensureIcons() awaits the same
      // promise, and the next install after it resolves will draw them.
      void loadCountries();
      return;
    }

    const map = this.map;
    this.addSource(COUNTRIES_SOURCE, { type: 'geojson', data: data as never });

    const beneath = firstSymbolLayer(map);

    for (const r of regions) {
      const filter = ['in', ['get', 'a3'], ['literal', r.codes]] as never;
      this.addLayer(
        {
          id: `region-fill-${r.id}`,
          type: 'fill',
          source: COUNTRIES_SOURCE,
          filter,
          paint: { 'fill-color': r.fillColor, 'fill-opacity': 0 },
        },
        beneath,
      );
      if (r.lineWidth > 0) {
        this.addLayer(
          {
            id: `region-line-${r.id}`,
            type: 'line',
            source: COUNTRIES_SOURCE,
            filter,
            layout: { 'line-join': 'round' },
            paint: { 'line-color': r.lineColor, 'line-width': r.lineWidth, 'line-opacity': 0 },
          },
          beneath,
        );
      }
    }
  }

  /**
   * Annotation sources and layers.
   *
   * Installed whenever the project has any, with empty sources — the geometry
   * arrives per frame, because lines and arrows draw themselves in and the
   * shape at t=0.3 is genuinely a different shape, not a faded one.
   */
  private installAnnotations(): void {
    if ((this.project.annotations?.length ?? 0) === 0) return;
    for (const id of Object.values(ANNOTATION_SOURCES)) {
      this.addSource(id, { type: 'geojson', data: emptyCollection() });
    }
    for (const spec of annotationLayers()) this.addLayer(spec);
  }

  /** Marker images the project needs, as (sprite id, source URL) pairs. */
  markerImages(): Array<{ id: string; url: string }> {
    return this.project.markers
      .filter((m) => m.pin?.style === 'image' && m.pin.imageUrl)
      .map((m) => ({ id: markerImageId(m.id, m.pin!.imageUrl), url: m.pin!.imageUrl! }));
  }

  /** Images used by annotations, on the same sprite path as marker photos. */
  private annotationImages(): Array<{ id: string; url: string }> {
    return (this.project.annotations ?? [])
      .filter((a): a is Extract<typeof a, { kind: 'image' }> => a.kind === 'image' && !!a.imageUrl)
      .map((a) => ({ id: annotationImageId(a.id, a.imageUrl), url: a.imageUrl }));
  }

  /**
   * Take a project whose only change is its notes, without tearing the
   * layers down. Moving a note by dragging calls this on every pointer move,
   * and a full rebuild there would make the whole map flicker. Returns false
   * when a rebuild is needed after all (notes added to or removed from an
   * empty list, or a new picture to load).
   */
  swapAnnotations(next: Project): boolean {
    const had = (this.project.annotations?.length ?? 0) > 0;
    const has = (next.annotations?.length ?? 0) > 0;
    if (had !== has) return false;
    const ids = (p: Project) =>
      (p.annotations ?? [])
        .filter((a): a is Extract<typeof a, { kind: 'image' }> => a.kind === 'image' && !!a.imageUrl)
        .map((a) => annotationImageId(a.id, a.imageUrl))
        .join('|');
    if (ids(next) !== ids(this.project)) return false;
    this.project = next;
    return true;
  }

  async ensureIcons(): Promise<void> {
    await Promise.all([
      ensureVehicleIcons(this.map, this.vehiclePairs()),
      ensureMarkerImages(this.map, [...this.markerImages(), ...this.annotationImages()]),
      // Boundary geometry is a network fetch, so the export path has to await
      // it too — otherwise the first frames would render without their fills.
      (this.project.regions?.length ?? 0) > 0
        ? loadCountries().then(() => {
            if (!this.map.getSource(COUNTRIES_SOURCE)) this.installRegions();
          })
        : Promise.resolve(),
    ]);
  }

  install(theme: MarkerTheme = DEFAULT_THEME): void {
    this.teardown();
    const map = this.map;

    this.installRegions();
    this.installAnnotations();

    for (const r of this.project.routes) {
      this.addSource(`route-${r.id}`, {
        type: 'geojson',
        data: emptyLine(),
      });
      if (r.shadow) {
        // A blurred copy, nudged down and to the side, so the flight line
        // reads as floating above the map.
        this.addLayer({
          id: `route-line-shadow-${r.id}`,
          type: 'line',
          source: `route-${r.id}`,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': 'rgba(0,0,0,0.38)',
            'line-width': (r.widthPx ?? 4) + 1.5,
            'line-blur': 4,
            'line-translate': [7, 11],
          },
        });
      }
      this.addLayer({
        id: `route-line-${r.id}`,
        type: 'line',
        source: `route-${r.id}`,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': r.color ?? '#e8590c',
          'line-width': r.widthPx ?? 4,
        },
      });
      if (r.vehicle && r.vehicle.model && hasModel(r.vehicle.icon)) {
        // A 3D model, drawn for each frame into its own image already turned
        // and tilted, so the layer itself stays level with the screen.
        const img = modelImageId(r.id);
        if (!this.map.hasImage(img)) {
          this.map.addImage(img, { width: MODEL_PX, height: MODEL_PX, data: new Uint8Array(MODEL_PX * MODEL_PX * 4) }, { pixelRatio: 2 });
        }
        this.modelKeys.delete(r.id);
        this.addSource(`vehicle-${r.id}`, { type: 'geojson', data: emptyPoint() });
        this.addLayer({
          id: `route-vehicle-${r.id}`,
          type: 'symbol',
          source: `vehicle-${r.id}`,
          layout: {
            'icon-image': img,
            // Bigger than the flat icons: a model needs room to show its shape.
            'icon-size': ['*', 1, ['coalesce', ['get', 'size'], 1]],
            'icon-rotation-alignment': 'viewport',
            'icon-pitch-alignment': 'viewport',
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          },
          paint: {
            'icon-opacity': ['coalesce', ['get', 'opacity'], 0],
          },
        });
      } else if (r.vehicle) {
        // A sprite that rides the path, rotated to face its direction of
        // travel. Replaces the plain head dot for modes that have a vehicle.
        this.addSource(`vehicle-${r.id}`, { type: 'geojson', data: emptyPoint() });
        this.addLayer({
          id: `route-vehicle-${r.id}`,
          type: 'symbol',
          source: `vehicle-${r.id}`,
          layout: {
            'icon-image': r.vehicle.icon.startsWith('emoji:')
              ? ['case', ['==', ['get', 'mirror'], true],
                  vehicleImageId(r.vehicle.icon, r.vehicle.color, true),
                  vehicleImageId(r.vehicle.icon, r.vehicle.color)]
              : vehicleImageId(r.vehicle.icon, r.vehicle.color),
            'icon-size': ['*', r.vehicle.icon.startsWith('photo:') ? 0.42 : 0.55, ['coalesce', ['get', 'size'], 1]],
            // Rotate against the map so the vehicle keeps facing along the
            // road even when the camera itself is rotating. Upright ones
            // (a balloon, an emoji, a photo) stay level with the screen.
            'icon-rotation-alignment': r.vehicle.upright ? 'viewport' : 'map',
            'icon-rotate': r.vehicle.upright ? 0 : ['coalesce', ['get', 'bearing'], 0],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          },
          paint: {
            'icon-opacity': ['coalesce', ['get', 'opacity'], 0],
          },
        });
      } else {
        // Moving head dot at the tip of the drawn route.
        this.addSource(`head-${r.id}`, { type: 'geojson', data: emptyPoint() });
        this.addLayer({
          id: `route-head-${r.id}`,
          type: 'circle',
          source: `head-${r.id}`,
          paint: {
            'circle-radius': (r.widthPx ?? 4) + 3,
            'circle-color': '#ffffff',
            'circle-stroke-color': r.color ?? '#e8590c',
            'circle-stroke-width': 2,
          },
        });
      }
    }

    // Markers carry their resolved appearance as feature properties, so one
    // source + a few data-driven layers cover every pin style.
    this.addSource('markers', {
      type: 'geojson',
      promoteId: 'id',
      data: {
        type: 'FeatureCollection',
        features: this.project.markers.map((m) => {
          const pin = m.pin ?? DEFAULT_PIN;
          return {
            type: 'Feature' as const,
            id: m.id,
            properties: {
              id: m.id,
              label: m.label ?? '',
              style: pin.style,
              color: pin.color,
              size: pin.size,
              showLabel: pin.showLabel ? 1 : 0,
              emoji: pin.emoji ?? '',
              labelSize: pin.labelSize ?? 1,
              ...(pin.labelColor ? { labelColor: pin.labelColor } : {}),
              labelFont: pin.labelFont ?? 'regular',
              sprite:
                pin.style === 'pin'
                  ? vehicleImageId('pinshape', pin.color)
                  : pin.style === 'marker'
                    ? vehicleImageId('markershape', pin.color)
                    : pin.style === 'image'
                      ? markerImageId(m.id, pin.imageUrl)
                      : '',
              bubble: m.label ?? '',
            },
            geometry: { type: 'Point' as const, coordinates: m.coordinate },
          };
        }),
      },
    });

    // Dot style.
    this.addLayer({
      id: 'marker-dots',
      type: 'circle',
      source: 'markers',
      filter: ['==', ['get', 'style'], 'dot'],
      paint: {
        'circle-color': ['coalesce', ['get', 'color'], '#ffd43b'],
        'circle-stroke-color': '#0e1726',
        'circle-stroke-width': 2,
        'circle-radius': [
          '*',
          ['*', 7, ['coalesce', ['get', 'size'], 1]],
          ['coalesce', ['feature-state', 'scale'], 0],
        ],
        'circle-opacity': ['coalesce', ['feature-state', 'opacity'], 0],
        'circle-stroke-opacity': ['coalesce', ['feature-state', 'opacity'], 0],
      },
    });

    // Pin / marker / image styles all render as a bottom-anchored sprite.
    this.addLayer({
      id: 'marker-sprites',
      type: 'symbol',
      source: 'markers',
      filter: ['in', ['get', 'style'], ['literal', ['pin', 'marker', 'image']]],
      layout: {
        'icon-image': ['get', 'sprite'],
        // Size comes from a feature PROPERTY, not feature-state: MapLibre
        // rejects feature-state in layout properties, and icon-size is
        // layout. So sprite pins animate in on opacity alone (a paint
        // property) rather than the scale-pop the dot style uses.
        'icon-size': ['*', 0.5, ['coalesce', ['get', 'size'], 1]],
        'icon-anchor': 'bottom',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: { 'icon-opacity': ['coalesce', ['feature-state', 'opacity'], 0] },
    });

    // Emoji renders as text — no sprite rasterisation needed.
    this.addLayer({
      id: 'marker-emoji',
      type: 'symbol',
      source: 'markers',
      filter: ['==', ['get', 'style'], 'emoji'],
      layout: {
        'text-field': ['get', 'emoji'],
        'text-font': [theme.font],
        'text-size': ['*', 28, ['coalesce', ['get', 'size'], 1]],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-opacity': ['coalesce', ['feature-state', 'opacity'], 0] },
    });

    // Bubble: the name inside a rounded badge, so no separate label.
    this.addLayer({
      id: 'marker-bubbles',
      type: 'symbol',
      source: 'markers',
      filter: ['==', ['get', 'style'], 'bubble'],
      layout: {
        'text-field': ['get', 'bubble'],
        'text-font': [theme.font],
        'text-size': ['*', 14, ['coalesce', ['get', 'size'], 1]],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'text-padding': 0,
      },
      paint: {
        'text-color': '#ffffff',
        'text-halo-color': ['coalesce', ['get', 'color'], '#e8590c'],
        'text-halo-width': 2.5,
        'text-opacity': ['coalesce', ['feature-state', 'opacity'], 0],
      },
    });

    this.addLayer({
      id: 'marker-labels',
      type: 'symbol',
      source: 'markers',
      filter: ['==', ['get', 'showLabel'], 1],
      layout: {
        'text-field': ['get', 'label'],
        // Bold and italic come from the same font server as the basemap.
        'text-font': ['match', ['get', 'labelFont'], 'bold', ['literal', ['Noto Sans Bold']], 'italic', ['literal', ['Noto Sans Italic']], ['literal', [theme.font]]],
        'text-size': ['*', 15, ['coalesce', ['get', 'labelSize'], 1]],
        'text-offset': [0, 1.3],
        'text-anchor': 'top',
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': ['coalesce', ['get', 'labelColor'], theme.textColor],
        'text-halo-color': theme.haloColor,
        'text-halo-width': 1.4,
        'text-opacity': ['coalesce', ['feature-state', 'opacity'], 0],
      },
    });
  }

  apply(frame: FrameState): void {
    const map = this.map;

    map.jumpTo({
      center: frame.camera.center,
      zoom: frame.camera.zoom,
      bearing: frame.camera.bearing,
      pitch: frame.camera.pitch,
    });

    if ((this.project.annotations?.length ?? 0) > 0) {
      const geo = buildAnnotationGeometry(this.project.annotations!, frame);
      setData(map, ANNOTATION_SOURCES.line, geo.lines);
      setData(map, ANNOTATION_SOURCES.fill, geo.fills);
      setData(map, ANNOTATION_SOURCES.point, geo.points);
    }

    for (const r of this.project.regions ?? []) {
      const progress = frame.regions[r.id]?.progress ?? 0;
      // Paint properties, not feature-state: the fill is per LAYER (one
      // colour and opacity for the whole set), and setPaintProperty is the
      // cheapest way to animate that.
      if (map.getLayer(`region-fill-${r.id}`)) {
        map.setPaintProperty(`region-fill-${r.id}`, 'fill-opacity', r.fillOpacity * progress);
      }
      if (map.getLayer(`region-line-${r.id}`)) {
        map.setPaintProperty(`region-line-${r.id}`, 'line-opacity', progress);
      }
    }

    for (const r of this.project.routes) {
      const progress = frame.routeProgress[r.id] ?? 0;
      const cum = this.cumulative.get(r.id)!;
      const coords = sliceLine(r.coordinates, cum, progress);
      const routeSrc = map.getSource(`route-${r.id}`) as maplibregl.GeoJSONSource | undefined;
      // A frame can land between a style swap and the re-install; skip
      // rather than throw — the next frame will paint correctly.
      if (!routeSrc) continue;
      routeSrc.setData(
        coords.length >= 2
          ? {
              type: 'Feature',
              properties: {},
              geometry: { type: 'LineString', coordinates: coords },
            }
          : emptyLine(),
      );

      const vehicle = frame.vehicles[r.id];
      if (vehicle && vehicle.opacity > 0 && r.vehicle?.model && hasModel(r.vehicle.icon)) {
        this.drawModelFor(r.id, r.vehicle.icon, r.vehicle.color, vehicle.bearing - frame.camera.bearing, frame.camera.pitch ?? 0);
      }
      const vehicleSrc = map.getSource(`vehicle-${r.id}`) as
        | maplibregl.GeoJSONSource
        | undefined;
      if (vehicleSrc) {
        vehicleSrc.setData(
          vehicle && vehicle.opacity > 0
            ? {
                type: 'Feature',
                properties: {
                  bearing: vehicle.bearing,
                  opacity: vehicle.opacity,
                  size: vehicle.size,
                  // Heading on screen: east of the camera's bearing means
                  // travelling right, where a left-facing emoji is mirrored.
                  mirror: (((vehicle.bearing - frame.camera.bearing) % 360) + 360) % 360 < 180,
                },
                geometry: { type: 'Point', coordinates: vehicle.coordinate },
              }
            : emptyPoint(),
        );
      }

      const headSrc = map.getSource(`head-${r.id}`) as
        | maplibregl.GeoJSONSource
        | undefined;
      if (headSrc) {
        headSrc.setData(
          coords.length >= 2 && progress > 0 && progress < 1
            ? {
                type: 'Feature',
                properties: {},
                geometry: {
                  type: 'Point',
                  coordinates: coords[coords.length - 1]!,
                },
              }
            : emptyPoint(),
        );
      }
    }

    if (!map.getSource('markers')) return;
    for (const m of this.project.markers) {
      const s = frame.markers[m.id] ?? { opacity: 0, scale: 0 };
      map.setFeatureState(
        { source: 'markers', id: m.id },
        { opacity: s.opacity, scale: s.scale },
      );
    }
  }
}

// maplibre types are imported as a namespace only where needed
import type maplibregl from 'maplibre-gl';

/**
 * Ownership is decided by id prefix. Keep these in sync with install().
 * Anything else on the map belongs to the basemap style and must be left
 * alone.
 */
function isOwnedLayer(id: string): boolean {
  return (
    id.startsWith('marker-') ||
    id.startsWith('route-line-') ||
    id.startsWith('route-head-') ||
    id.startsWith('route-vehicle-') ||
    id.startsWith('region-') ||
    id.startsWith('annotation-') ||
    false
  );
}

function isOwnedSource(id: string): boolean {
  return (
    id.startsWith('route-') ||
    id.startsWith('head-') ||
    id.startsWith('vehicle-') ||
    id === 'markers' ||
    id === COUNTRIES_SOURCE ||
    id.startsWith('mm-ann-')
  );
}

/** One shared source holding every country; layers filter it by code. */
export const COUNTRIES_SOURCE = 'mm-countries';

function emptyLine(): GeoJSON.Feature {
  return {
    type: 'Feature',
    properties: {},
    geometry: { type: 'LineString', coordinates: [] },
  };
}

function emptyPoint(): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features: [] };
}


/**
 * Id of the basemap's first symbol layer.
 *
 * Region fills go under it so place names stay readable on top of a
 * highlight; a fill painted over every label makes the map unreadable at
 * exactly the moment the viewer wants to know which countries these are.
 */
function firstSymbolLayer(map: MLMap): string | undefined {
  const layers = map.getStyle()?.layers ?? [];
  for (const l of layers) {
    if (l.type === 'symbol' && !isOwnedLayer(l.id)) return l.id;
  }
  return undefined;
}


function emptyCollection(): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features: [] };
}

/** Set a source's data if it exists. A frame can land mid style-swap. */
function setData(map: MLMap, id: string, data: GeoJSON.FeatureCollection): void {
  const src = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
  src?.setData(data);
}

const hiddenBasemap = new WeakMap<MLMap, Map<string, 'visible' | 'none'>>();

/**
 * Hide or show every basemap layer (land, water, roads, labels), leaving the
 * trip's own layers alone. With the basemap hidden the map canvas is
 * transparent apart from routes, pins, notes and regions, which is what a
 * green-screen export draws over its key colour. Showing restores each
 * layer's own visibility, so the label switches are kept.
 */
export function setBasemapHidden(map: MLMap, hidden: boolean): void {
  const style = map.getStyle();
  if (!style?.layers) return;
  let saved = hiddenBasemap.get(map);
  if (hidden) {
    if (!saved) {
      saved = new Map();
      hiddenBasemap.set(map, saved);
    }
    for (const l of style.layers) {
      if (isOwnedLayer(l.id) || saved.has(l.id)) continue;
      const v = (map.getLayoutProperty(l.id, 'visibility') as 'visible' | 'none' | undefined) ?? 'visible';
      saved.set(l.id, v);
      map.setLayoutProperty(l.id, 'visibility', 'none');
    }
  } else if (saved) {
    for (const [id, v] of saved) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', v);
    hiddenBasemap.delete(map);
  }
}

/** A new style brings new layers: drop what was saved for the old ones. */
export function forgetBasemap(map: MLMap): void {
  hiddenBasemap.delete(map);
}

/** MapLibre image id of a route's 3D vehicle picture. */
export function modelImageId(routeId: string): string {
  return `mm-v3d-${routeId}`;
}
