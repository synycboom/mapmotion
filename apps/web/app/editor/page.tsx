'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import {
  DEFAULT_ANNOTATION,
  annotationSpec,
  autoStopZooms,
  beatPeriodMs,
  compileTrip,
  quantiseDurations,
  sceneAt,
  tripSegments,
  fitToLength,
  DEFAULT_PIN,
  PIN_STYLES,
  type Annotation,
  type AnnotationKind,
  type AudioTrack,
  type ImportedTrack,
  type PinAppearance,
  type LegMode,
  type LngLat,
  type PlaceHit,
  type Project,
  type TripStop,
  BEARING_MODES,
  DIRECTOR_MODES,
  TRAVEL_MODES,
  ZOOM_PRESETS,
  checkLook,
  checkTitles,
  checkTripPlan,
  type LookInput,
  type TitlesInput,
  type TripPlanInput,
} from '@mapmotion/engine';
import { FrameApplier, forgetBasemap, setBasemapHidden } from '../../lib/applyFrame';
import { bitrateFor, canEncodeMp4, exportVideo, type ExportFormat, type ExportResult } from '../../lib/exporter';
import { STYLES, getStyle, customStyle, type StyleDef } from '../../lib/styles';
import {
  DEFAULT_APPEARANCE,
  DEFAULT_CAMERA,
  FORMATS,
  decodeState,
  encodeState,
  scaledDims,
  type CameraSettings,
  type FormatId,
  type Quality,
  type MapAppearance,
} from '../../lib/urlState';
import { CameraPanel } from '../../components/CameraPanel';
import { AudioPanel } from '../../components/AudioPanel';
import { AudioPreview, type AudioSource } from '../../lib/audioSource';
import { PlaceSearch } from '../../components/PlaceSearch';
import { MapControls } from '../../components/MapControls';
import { LanguagePicker } from '../../components/UiLanguage';
import { StopPlacer } from '../../components/StopPlacer';
import { TimelineImport, type TimelinePick } from '../../components/TimelineImport';
import type { LegLookChange } from '../../components/LegLook';
import { setVehiclePhoto } from '../../lib/vehicleIcons';
import { nameForPoint } from '../../lib/nameAt';
import { StopList } from '../../components/StopList';
import { useLegRoutes } from '../../lib/useLegRoutes';
import { TrackImport } from '../../components/TrackImport';
import { PhotoImport } from '../../components/PhotoImport';
import type { ImportedPhotos } from '../../lib/photoImport';
import { TEMPLATES, getTemplate } from '../../lib/templates';
import { drawTitles } from '../../lib/drawTitles';
import { ProjectLibrary } from '../../components/ProjectLibrary';
import { AppearancePanel } from '../../components/AppearancePanel';
import {
  applyLabelVisibility,
  applyLabelDensity,
  applyLabelLanguage,
  applyGrid,
  applyProjection,
  applyTerrain,
  applySky,
  countLabelLayers,
  type LabelCategory,
} from '../../lib/mapAppearance';
import { saveProject, type NewProject, type SavedProject } from '../../lib/projectLibrary';
import { ColorPicker } from '../../components/ColorPicker';
import { NoteEditor } from '../../components/NoteEditor';
import { DEFAULT_EXTRAS, drawHud, type TravelExtras } from '../../lib/drawHud';
import { CORNERS, cornerInset, isCorner, type Corner } from '../../lib/layout';
import { opaqueHex } from '../../lib/color';
import { decodeExtras, encodeExtras, type AnnotationExtra } from '../../lib/extras';
import { countryVisits, recapTotals } from '@mapmotion/engine';
import { loadCountries, type CountryCollection } from '../../lib/countries';
import { alpha2, makeCountryLookup } from '../../lib/countryLookup';
import { ensureFlags } from '../../lib/flags';
import type { RecapData } from '../../lib/drawRecap';

/** How long the recap's closing card plays after the last stop. */
const RECAP_CARD_MS = 4500;
const RECAP_PASTELS = ['#ffadad', '#ffd6a5', '#fdffb6', '#caffbf', '#9bf6ff', '#a0c4ff', '#bdb2ff', '#ffc6ff', '#b5ead7', '#ffdac1'];

/** The route colour every trip starts with. */
const DEFAULT_ROUTE_COLOR = '#e8590c';

/** What sits behind the route: the map, or a solid key colour for CapCut. */
type Backdrop = 'map' | 'green' | 'blue';
const CHROMA: Record<Exclude<Backdrop, 'map'>, string> = { green: '#00ff00', blue: '#0000ff' };
const ROAD_MODES = new Set(['car', 'walk', 'bike', 'moto']);
const DEFAULT_TITLE_COLOR = '#ffffff';
const DEFAULT_TITLE_SCRIM = '#060c168c';
import { Timeline } from '../../components/Timeline';
import { useNarrow, usePreviewFit } from '../../lib/responsive';

/** Widest screen where the AI Director is a drawer rather than a column. */
const DOCK_MIN_PX = 1280;
import { EditorShell } from '../../components/EditorShell';
import { Storyboard } from '../../components/Storyboard';
import { RegionPanel, type RegionSetting } from '../../components/RegionPanel';
import {
  AnnotatePanel,
  newAnnotation,
  type AnnotationSetting,
} from '../../components/AnnotatePanel';
import { initAnalytics, track, trackOnce } from '../../lib/analytics';
import {
  asRecord,
  describeChange,
  installDirectorApi,
  type DirectorApi,
  type DirectorChange,
  type DirectorProposal,
  type DirectorRefusal,
} from '../../lib/director';

/** localStorage key for the visitor's "review the Director's changes" switch. */
const REVIEW_KEY = 'mapmotion.director.review';
import { tilesForPlayback, warmSources, warmTiles } from '../../lib/tileWarm';
import { CREDIT_FOR_DESCRIPTION, drawCredit, isCreditMode, type CreditMode } from '../../lib/drawCredit';
import { DirectorDock } from '../../components/DirectorDock';

declare global {
  interface Window {
    __exportResult?: Record<string, unknown>;
    __exportB64?: string;
    __map?: maplibregl.Map;
    __mmProject?: Project;
    __mmDiag?: () => Record<string, unknown>;
  }
}

const DEFAULT_STOPS: TripStop[] = [
  { name: 'Bangkok', coordinate: [100.5018, 13.7563] },
  { name: 'Tokyo', coordinate: [139.6917, 35.6895] },
  { name: 'San Francisco', coordinate: [-122.4194, 37.7749] },
];

export default function Editor() {
  // The map lives in a div of our own, not in one React renders. On a phone
  // the shell moves the preview to another branch of the page once it knows
  // the screen is narrow, and React then remounts the preview's elements: a
  // map created in the first one was left in a detached div, so the preview
  // stayed black while the timeline ran. The slot below adopts this div
  // wherever it mounts.
  const containerRef = useRef<HTMLDivElement | null>(null);
  if (typeof document !== 'undefined' && containerRef.current === null) {
    const host = document.createElement('div');
    host.style.width = '100%';
    host.style.height = '100%';
    containerRef.current = host;
  }
  const mapSlot = useCallback((slot: HTMLDivElement | null) => {
    const host = containerRef.current;
    if (!slot || !host || host.parentNode === slot) return;
    slot.appendChild(host);
    mapRef.current?.resize();
    mapRef.current?.triggerRepaint();
  }, []);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const applierRef = useRef<FrameApplier | null>(null);
  const projectRef = useRef<Project | null>(null);
  const styleRef = useRef<StyleDef>(getStyle('liberty'));
  const playingRef = useRef(false);
  const playheadRef = useRef(0);
  const rafRef = useRef(0);
  const autotestRanRef = useRef(false);

  const [booted, setBooted] = useState(false);
  const [stops, setStops] = useState<TripStop[]>(DEFAULT_STOPS);
  const [legModes, setLegModes] = useState<LegMode[]>(['air', 'air']);
  // Geometry from imported GPX/KML, parallel to legs. Too large for the URL,
  // so an imported leg that is reloaded from a link falls back to an arc
  // until the file is re-imported (or the project is loaded from the
  // library, which does persist geometry).
  const [trackGeometries, setTrackGeometries] = useState<(LngLat[] | null)[]>([]);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [routeColor, setRouteColor] = useState(DEFAULT_ROUTE_COLOR);
  const [backdrop, setBackdrop] = useState<Backdrop>('map');
  /** Output size, frame rate and bitrate (the CapCut presets set all three). */
  const [quality, setQuality] = useState<Quality>('720');
  const [fps, setFps] = useState<25 | 30 | 50 | 60>(30);
  const [bitrate, setBitrate] = useState<'standard' | 'high'>('standard');
  /** Travel extras: counter, pop-in place names, vehicle. */
  const [extras, setExtras] = useState<TravelExtras>(DEFAULT_EXTRAS);
  const extrasRef = useRef(extras);
  extrasRef.current = extras;
  /** Corner map: which corner, or null for the full frame. */
  const [pip, setPip] = useState<Corner | null>(null);
  const [credit, setCredit] = useState<CreditMode>('corner');
  const creditRef = useRef<CreditMode>('corner');
  creditRef.current = credit;
  // A corner map always sits on a key colour; green unless blue is chosen.
  const keyName: Backdrop = pip && backdrop === 'map' ? 'green' : backdrop;
  const backdropRef = useRef<Backdrop>('map');
  backdropRef.current = keyName;
  /** Hide the basemap only for a full-frame green screen. */
  const hideBaseRef = useRef(false);
  hideBaseRef.current = keyName !== 'map' && !pip;
  const [titleColor, setTitleColor] = useState(DEFAULT_TITLE_COLOR);
  const [titleScrim, setTitleScrim] = useState(DEFAULT_TITLE_SCRIM);
  const [outro, setOutro] = useState(false);
  const [mode, setMode] = useState<'quick' | 'studio'>('quick');
  const [legDurations, setLegDurations] = useState<(number | null)[]>([]);
  const [stopDwells, setStopDwells] = useState<(number | null)[]>([]);
  const [selected, setSelected] = useState<{ kind: 'leg' | 'stop'; index: number } | null>(null);
  const [pin, setPin] = useState<PinAppearance>(DEFAULT_PIN);
  // Per-stop marker overrides, parallel to stops. Photo import fills these
  // with the user's own photographs, which is the whole point of it.
  const [pinOverrides, setPinOverrides] = useState<(Partial<PinAppearance> | null)[]>([]);
  const [appearance, setAppearance] = useState<MapAppearance>(DEFAULT_APPEARANCE);
  const [camera, setCamera] = useState<CameraSettings>(DEFAULT_CAMERA);
  // Decoded samples are megabytes and not serialisable, so they live beside
  // the project rather than inside it; only the AudioTrack metadata is
  // compiled in, saved and exported.
  const [audio, setAudio] = useState<AudioSource | null>(null);
  const audioPreviewRef = useRef<AudioPreview | null>(null);
  const [layerCounts, setLayerCounts] = useState<Record<LabelCategory, number>>({
    places: 0, countries: 0, roads: 0, water: 0, pois: 0,
  });
  const [libraryKey, setLibraryKey] = useState(0);
  const [savedAs, setSavedAs] = useState<string | null>(null);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('video');
  const exportFormatState = exportFormat;
  // Set synchronously, so a second export can't start in the same tick as
  // the first (the `exporting` state only changes on the next render).
  const exportingRef = useRef(false);
  const [format, setFormat] = useState<FormatId>('16x9');
  const [speed, setSpeed] = useState(1);
  const [res, setRes] = useState(1);
  const [styleId, setStyleId] = useState('liberty');
  const [extraStyle, setExtraStyle] = useState<StyleDef | null>(null);

  const [ready, setReady] = useState(false);
  const [styleLoading, setStyleLoading] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [playheadMs, setPlayheadMs] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  /** Frame count and time left while exporting. */
  const [eta, setEta] = useState<{ frame: number; total: number; seconds: number } | null>(null);
  const [exportNote, setExportNote] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mapErrors, setMapErrors] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  /** Which panel the rail has open; null means the map has the whole screen. */
  const [activePanel, setActivePanel] = useState<string | null>('trip');
  /** Country/group highlights. Boundary geometry is fetched on demand. */
  const [regions, setRegions] = useState<RegionSetting[]>([]);
  const [annotations, setAnnotations] = useState<AnnotationSetting[]>([]);
  /** Index of the annotation currently collecting map clicks, or null. */
  const [placing, setPlacing] = useState<number | null>(null);
  /** "Place on map" mode for stops: click to add, drag to move. */
  const [stopPlacing, setStopPlacing] = useState(false);
  /** The outline of a shape being drawn, in overlay pixels. */
  const [draft, setDraft] = useState<{ from: [number, number]; to: [number, number]; points?: [number, number][] } | null>(null);
  /** Pen stroke in progress: overlay points to draw, client points to place. */
  const penRef = useRef<{ overlay: [number, number][]; client: [number, number][] } | null>(null);
  const [selectedAnnotation, setSelectedAnnotation] = useState<number | null>(null);
  /** Lets the map's style.load handler reach the latest appearance. */
  const applyAppearanceRef = useRef<(() => void) | null>(null);

  // ---- responsive layout ----
  const narrow = useNarrow();
  // Below this width the AI Director would squeeze the preview, so it is a
  // drawer that opens from the header instead of a docked column.
  const compact = useNarrow(DOCK_MIN_PX - 1);
  const [directorChoice, setDirectorChoice] = useState<boolean | null>(null);
  const directorOpen = directorChoice ?? !compact;
  const directorDocked = !compact;
  const previewRef = useRef<HTMLDivElement>(null);
  // The output frame, the corner box when there is one, and the map's size.
  // The layout is always worked out at the 720p size; 1080p renders the
  // same picture at 1.5x the pixels, so a 1080p video looks like the 720p
  // one, only sharper, instead of showing more map with thinner lines.
  const frameDims = scaledDims(format, res);
  const outScale = scaledDims(format, 1, quality).width / scaledDims(format, 1).width;
  const inset = pip ? cornerInset(frameDims.width, frameDims.height, pip) : null;
  const mapDims = inset ? { width: inset.w, height: inset.h } : frameDims;
  const frameDimsRef = useRef(frameDims);
  frameDimsRef.current = frameDims;
  const insetRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  insetRef.current = inset ? { x: inset.x, y: inset.y, w: inset.w, h: inset.h } : null;
  // The credit's box on a card: inside the map, clear of the rounded corners.
  // The exporter uses the same numbers.
  const creditBoxRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  creditBoxRef.current = inset
    ? { x: inset.x + inset.radius * 0.35, y: inset.y, w: inset.w - inset.radius * 0.7, h: inset.h - inset.radius * 0.15 }
    : null;
  // On a full-frame key colour the basemap isn't in the video, so its credit
  // goes; road routes still credit the OpenStreetMap data.
  const creditText =
    keyName !== 'map' && !inset
      ? legModes.some((m) => ROAD_MODES.has(m))
        ? 'Routes © OpenStreetMap contributors'
        : undefined
      : styleRef.current.attribution;
  const creditTextRef = useRef<string | undefined>(undefined);
  creditTextRef.current = creditText;
  const fitDims = frameDims;
  // Stacked, the preview gets half the screen and the controls scroll under
  // it. Side by side, it gets the window minus the transport row.
  const scale = usePreviewFit(
    previewRef,
    fitDims.width,
    fitDims.height,
    narrow ? 0.52 : 1,
    narrow ? 24 : 210,
  );

  // Road geometry for any leg set to 'drive'. Missing/failed lookups come
  // back as null and compileTrip arcs instead.
  const { geometries: routedGeometries, statuses: routeStatuses, metrics: legMetrics } = useLegRoutes(
    stops,
    legModes,
  );

  // One geometry list for the compiler: imported tracks win on 'track' legs,
  // routed roads on 'drive' legs, nothing (arc) otherwise.
  const legGeometries = useMemo(
    () =>
      Array.from({ length: Math.max(0, stops.length - 1) }, (_, i) =>
        legModes[i] === 'file'
          ? trackGeometries[i] ?? null
          : routedGeometries[i] ?? null,
      ),
    [stops.length, legModes, trackGeometries, routedGeometries],
  );

  const legStatuses = useMemo(
    () =>
      Array.from({ length: Math.max(0, stops.length - 1) }, (_, i) => {
        if (legModes[i] !== 'file') return routeStatuses[i] ?? 'idle';
        return trackGeometries[i]?.length ? 'ok' : 'fallback';
      }),
    [stops.length, legModes, trackGeometries, routeStatuses],
  );

  const lastBaseRef = useRef<Project | null>(null);
  /** The compiled trip, without notes — recomputed whenever the inputs change. */
  const baseProject = useMemo<Project | null>(() => {
    if (stops.length < 2) return null;
    // Photo vehicles: the icon id carries a key, the picture lives here.
    for (const st of stops) {
      if (st.legPhoto && st.legVehicle?.startsWith('photo:')) setVehiclePhoto(st.legVehicle.slice(6), st.legPhoto);
    }
    const out = mapDims;
    const compiled = compileTrip('Trip', stops, {
      format: { width: out.width, height: out.height, fps },
      zoomPreset: camera.zoomPreset,
      stopZooms: camera.stopZooms,
      stopBearings: camera.stopBearings,
      stopPitches: camera.stopPitches,
      shot: camera.shot,
      arc: camera.arc,
      bearing: camera.bearing,
      bearingMode: camera.bearingMode,
      orbitDeg: camera.orbit,
      travelEasing: camera.easing,
      pitch: appearance.pitch,
      // With pop-in names the pins' own labels would say it twice.
      pin: extras.popLabels ? { ...pin, showLabel: false } : pin,
      pinOverrides,
      showVehicles: extras.vehicle,
      vehicleScale: extras.vehicleSize,
      vehicle3d: extras.vehicle3d === true,
      legDistances: legMetrics.map((m) => m?.distanceMeters ?? null),
      legDurations2: legMetrics.map((m) => m?.durationSeconds ?? null),
      dwellMs: Math.round(1200 / speed),
      legMs: Math.round(2600 / speed),
      legModes,
      legGeometries,
      legDurations,
      stopDwells,
      title,
      subtitle,
      outro,
      routeColor,
      titleColor: titleColor === DEFAULT_TITLE_COLOR ? undefined : titleColor,
      titleScrim: titleScrim === DEFAULT_TITLE_SCRIM ? undefined : titleScrim,
      regions,
      // The recap's closing card, and any extra hold asked for, play after
      // the last stop.
      flightShadow: extras.flightShadow,
      endHoldMs: Math.max(extras.recap && extras.recapCard !== false ? RECAP_CARD_MS : 0, (extras.holdEnd ?? 0) * 1000),
    });
    if (audio) compiled.audio = audio.track;
    return compiled;
  }, [
    stops,
    format,
    speed,
    res,
    legModes,
    legGeometries,
    legDurations,
    stopDwells,
    title,
    subtitle,
    outro,
    appearance.pitch,
    camera,
    audio,
    pin,
    pinOverrides,
    regions,
    routeColor,
    titleColor,
    titleScrim,
    pip,
    quality,
    fps,
    extras.popLabels,
    extras.vehicle,
    extras.vehicleSize,
    extras.vehicle3d,
    extras.recap,
    extras.recapCard,
    extras.holdEnd,
    extras.flightShadow,
    legMetrics,
  ]);

  // ---- Year recap: countries reached, flags, totals ----
  const [countryData, setCountryData] = useState<CountryCollection | null>(null);
  useEffect(() => {
    if (!extras.recap || countryData) return;
    void loadCountries().then((c) => c && setCountryData(c));
  }, [extras.recap, countryData]);
  const recapData = useMemo<RecapData | null>(() => {
    if (!extras.recap || !baseProject || !countryData) return null;
    const visits = countryVisits(baseProject, makeCountryLookup(countryData));
    const a2: Record<string, string> = {};
    for (const v of visits) a2[v.code] = alpha2(countryData, v.code);
    const durationMs = baseProject.format.durationMs;
    return {
      visits,
      a2,
      totals: recapTotals(baseProject, visits, {
        km: extras.recapKm,
        countries: extras.recapCountries,
        flights: extras.recapFlights,
        places: extras.recapPlaces,
      }),
      cardFromMs: extras.recapCard !== false ? durationMs - RECAP_CARD_MS + 300 : Infinity,
      durationMs,
    };
  }, [baseProject, countryData, extras.recap, extras.recapCard, extras.recapKm, extras.recapCountries, extras.recapFlights, extras.recapPlaces]);
  const recapRef = useRef<RecapData | null>(null);
  recapRef.current = recapData;
  useEffect(() => {
    if (recapData) void ensureFlags(Object.values(recapData.a2)).then(() => seek(playheadRef.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recapData]);

  /**
   * The compiled scene: the trip plus its notes. Notes are attached after
   * compiling rather than passed in: they are positioned in absolute
   * coordinates and timed as a fraction of the finished video, so they need
   * the duration the compiler produced. Kept as a separate step so dragging a
   * note doesn't recompile the trip or rebuild the map's layers.
   */
  const project = useMemo<Project | null>(() => {
    if (!baseProject) return null;
    const compiled: Project = { ...baseProject };
    const total = compiled.format.durationMs;
    // Ids follow the note's place in the list (not in the filtered list), so
    // the note editor can find each one's state in a frame.
    compiled.annotations = annotations
      .map((a, i) => ({ a, i }))
      .filter(({ a }) => a.coordinates.length >= (annotationSpec(a.kind)?.points ?? 1))
      .map(({ a, i }) => ({
        id: `ann-${i}`,
        rotation: a.rotation ?? 0,
        closed: a.closed ?? false,
        kind: a.kind,
        coordinates: a.coordinates.map((c) => [...c] as LngLat),
        color: a.color,
        opacity: 1,
        enterMs: Math.round(a.enterAt * total),
        enterDurationMs: DEFAULT_ANNOTATION.enterDurationMs,
        exitMs: a.exitAt === null ? null : Math.round(a.exitAt * total),
        exitDurationMs: DEFAULT_ANNOTATION.exitDurationMs,
        text: a.text,
        fontSize: a.fontSize,
        haloColor: DEFAULT_ANNOTATION.haloColor,
        imageUrl: a.imageUrl,
        sizePx: a.sizePx,
        widthPx: a.widthPx,
        // The fill takes the hue only; its own slider sets how see-through
        // it is, so a translucent outline doesn't also thin the fill.
        fillColor: opaqueHex(a.fillColor ?? a.color),
        fillOpacity: a.fillOpacity,
        dashed: a.dashed,
      })) as Annotation[];
    // Countries light up as the route reaches them.
    if (recapData && extras.recapLightUp !== false) {
      const single = extras.recapPalette === 'single';
      compiled.regions = [
        ...(compiled.regions ?? []),
        ...recapData.visits.map((v, i) => ({
          id: `recap-${v.code}`,
          codes: [v.code],
          fillColor: single ? routeColor : RECAP_PASTELS[i % RECAP_PASTELS.length]!,
          fillOpacity: 0.45,
          lineColor: '#ffffff',
          lineWidth: 1,
          enterMs: Math.max(0, Math.round(v.tMs)),
          enterDurationMs: 500,
        })),
      ];
    }
    return compiled;
  }, [baseProject, annotations, recapData, extras.recapLightUp, extras.recapPalette, routeColor]);

  /**
   * What automatic framing would choose for each stop — shown as the
   * placeholder in the stop list. Derived from the same function the compiler
   * uses, so the number in the UI is the number that renders.
   */
  const autoZooms = useMemo(
    () => autoStopZooms(stops, Math.min(mapDims.width, mapDims.height)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stops, mapDims.width, mapDims.height],
  );

  useEffect(() => {
    projectRef.current = project;
    // Exposed for e2e: the compiled scene is the only place to verify that a
    // control actually changed the render rather than just the UI.
    window.__mmProject = project ?? undefined;
  }, [project]);

  // Fetch the tiles playback will need while the visitor is still editing, so
  // the first play doesn't outrun them (lib/tileWarm.ts).
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !project || !map || exporting || styleLoading) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      const sources = warmSources(map as never);
      if (!sources.length) return;
      const urls = tilesForPlayback(project, sources, [project.format.width, project.format.height]);
      void warmTiles(urls, abort.signal);
    }, 800);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [project, ready, styleLoading, exporting]);

  // ---- boot: read URL state, then create the map with a resolved style ----
  useEffect(() => {
    let disposed = false;
    const params = new URLSearchParams(location.search);
    const autotest = params.has('autotest');

    const initial = decodeState(location.search, {
      stops: DEFAULT_STOPS,
      format: '16x9',
      legModes: [],
      appearance: DEFAULT_APPEARANCE,
      camera: DEFAULT_CAMERA,
      styleId: autotest ? 'minimal' : 'liberty',
      speed: 1,
      res: 1,
    });
    const extrasEarly = decodeExtras(params.get('x'), { pin: DEFAULT_PIN });
    setStops(
      initial.stops.map((st, i) => {
        const l = extrasEarly.legLooks?.[i];
        return l ? { ...st, ...(l.v ? { legVehicle: l.v } : {}), ...(l.c ? { legColor: l.c } : {}) } : st;
      }),
    );
    setLegModes(initial.legModes);
    setAppearance(initial.appearance);
    setCamera(initial.camera);
    setFormat(initial.format);
    setSpeed(initial.speed);
    setRes(initial.res);
    // Colours, pins, titles, regions and notes ride in `x=`.
    const extras = decodeExtras(params.get('x'), { pin: DEFAULT_PIN });
    if (extras.routeColor) setRouteColor(extras.routeColor);
    if (extras.travel) setExtras({ ...DEFAULT_EXTRAS, ...extras.travel });
    if (extras.stopDwells || extras.legDurations) {
      setStopDwells(extras.stopDwells ?? []);
      setLegDurations(extras.legDurations ?? []);
      setMode('studio');
    }
    const bgParam = params.get('bg');
    if (bgParam === 'green' || bgParam === 'blue') setBackdrop(bgParam);
    const pipParam = params.get('pip');
    if (isCorner(pipParam)) setPip(pipParam);
    const crParam = params.get('cr');
    if (isCreditMode(crParam)) setCredit(crParam);
    if (params.get('q') === '1080' || params.get('q') === '2160') setQuality(params.get('q') as Quality);
    const fpsParam = Number(params.get('fps'));
    if (fpsParam === 25 || fpsParam === 50 || fpsParam === 60) setFps(fpsParam);
    if (params.get('br') === 'high') setBitrate('high');
    if (extras.titleColor) setTitleColor(extras.titleColor);
    if (extras.titleScrim) setTitleScrim(extras.titleScrim);
    if (extras.pin) setPin(extras.pin);
    if (extras.title) setTitle(extras.title);
    if (extras.subtitle) setSubtitle(extras.subtitle);
    if (extras.outro) setOutro(true);
    if (extras.regions) setRegions(extras.regions);
    if (extras.annotations) setAnnotations(extras.annotations as unknown as AnnotationSetting[]);

    const styleUrlParam = params.get('styleUrl');
    const initialStyle = styleUrlParam
      ? customStyle(styleUrlParam, params.get('styleAttribution'))
      : getStyle(initial.styleId);
    if (styleUrlParam) setExtraStyle(initialStyle);
    styleRef.current = initialStyle;
    setStyleId(initialStyle.id);
    setBooted(true);

    // The funnel starts here. `from_link` separates people who arrived on
    // someone else's map from people starting cold — they behave completely
    // differently and averaging them together hides both.
    initAnalytics();
    track('editor_opened', {
      from_link: params.has('s'),
      stops: initial.stops.length,
      format: initial.format,
      style: initialStyle.id,
      zoom_preset: initial.camera.zoomPreset,
      viewport: window.innerWidth < 900 ? 'narrow' : 'wide',
    });

    const bootProject = compileTrip('Trip', initial.stops, {
      format: { ...scaledDims(initial.format, initial.res), fps: params.get('fps') === '60' ? 60 : 30 },
      zoomPreset: initial.camera.zoomPreset,
      stopZooms: initial.camera.stopZooms,
      stopBearings: initial.camera.stopBearings,
      stopPitches: initial.camera.stopPitches,
      arc: initial.camera.arc,
      bearing: initial.camera.bearing,
      bearingMode: initial.camera.bearingMode,
      orbitDeg: initial.camera.orbit,
      pitch: initial.appearance.pitch,
      dwellMs: Math.round(1200 / initial.speed),
      legMs: Math.round(2600 / initial.speed),
    });
    projectRef.current = bootProject;

    void (async () => {
      let resolved: string | maplibregl.StyleSpecification;
      try {
        resolved = (await initialStyle.resolve()) as string | maplibregl.StyleSpecification;
      } catch (e) {
        setError(`Style "${initialStyle.label}" failed to load: ${e}`);
        setStyleLoading(false);
        return;
      }
      if (disposed || !containerRef.current) return;

      const map = new maplibregl.Map({
        container: containerRef.current,
        style: resolved as never,
        center: bootProject.camera[0]!.camera.center,
        zoom: bootProject.camera[0]!.camera.zoom,
        interactive: false,
        // Stops can be tilted up to 85° (MapLibre's default stops at 60).
        maxPitch: 85,
        attributionControl: false,
        pixelRatio: 1,
        fadeDuration: 0,
        // The fly-through zooms all the time. By default MapLibre cancels the
        // tiles of the zoom it is leaving, so during playback they never
        // arrive and the map flashes its bare background. Keep them loading,
        // and keep more of them, so a replay draws from memory.
        cancelPendingTileRequestsWhileZooming: false,
        maxTileCacheSize: 1500,
        // The exporter reads this canvas back with drawImage() after awaiting
        // a settle, which is a different task from the one that rendered it.
        // Without this the contents of the drawing buffer at that point are
        // undefined — the headful-style suite documents getting an empty
        // buffer doing exactly this. It could not be made to fail under
        // SwiftShader here, so this is insurance rather than a measured fix,
        // but the failure it insures against is a black or stale frame in a
        // finished export and the measured cost was nil.
        //
        // maxTileCacheZoomLevels was tried here too and reverted: it changed
        // tiles fetched across a six-stop fly-through from 61 to 61.
        canvasContextAttributes: { preserveDrawingBuffer: true },
      });
      mapRef.current = map;
      window.__map = map;

      // iOS Safari discards WebGL contexts under memory pressure and when a
      // tab is backgrounded for a while. Without preventDefault the browser
      // will not restore it, and the user is left with a permanently blank
      // map and no explanation.
      const canvas = map.getCanvas();
      canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        setContextLost(true);
      });
      canvas.addEventListener('webglcontextrestored', () => {
        setContextLost(false);
        // Layers live in the lost context; reinstall them and repaint.
        applierRef.current = null;
        rebuildLayers();
        applyAppearanceRef.current?.();
        seek(playheadRef.current);
      });

      map.on('error', (e) => {
        const msg = (e as { error?: Error }).error?.message ?? String(e);
        console.error('[mm-map-error]', msg);
        setMapErrors((prev) => (prev.includes(msg) ? prev : [...prev, msg].slice(-5)));
      });

      map.on('style.load', () => {
        forgetBasemap(map);
        rebuildLayers();
        applyAppearanceRef.current?.();
        setStyleLoading(false);
        setReady(true);
      });

      map.once('load', () => {
        if (autotest && !autotestRanRef.current) {
          autotestRanRef.current = true;
          void runAutotest(map);
        }
      });

      window.__mmDiag = () => {
        const style = map.getStyle();
        return {
          styleName: style?.name,
          layerCount: style?.layers.length,
          sources: Object.keys(style?.sources ?? {}),
          styleLoaded: map.isStyleLoaded(),
          areTilesLoaded: map.areTilesLoaded(),
          canvas: { w: map.getCanvas().width, h: map.getCanvas().height },
          camera: {
            center: map.getCenter().toArray(),
            zoom: map.getZoom(),
            bearing: map.getBearing(),
            pitch: map.getPitch(),
          },
          stopCount: projectRef.current?.markers.length ?? 0,
        };
      };
    })();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafRef.current);
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Tear down and re-add our layers for the current project + style.
   * Deliberately does NOT check map.isStyleLoaded(): inside a 'style.load'
   * handler that can still report false, which would skip the very first
   * install. Callers that fire outside style.load do the check themselves.
   */
  const rebuildLayers = useCallback(() => {
    const map = mapRef.current;
    const proj = projectRef.current;
    if (!map || !proj) return;
    const s = styleRef.current;
    const applier = new FrameApplier(map, proj);
    applierRef.current = applier;
    try {
      applier.install({
        font: s.markerFont,
        textColor: s.markerTextColor,
        haloColor: s.markerHaloColor,
      });
      const t = Math.min(playheadRef.current, proj.format.durationMs);
      const frame = sceneAt(proj, t);
      applier.apply(frame);
      paintOverlay(frame.titles, frameDimsRef.current.width, frameDimsRef.current.height, frame, t);
      // Rasterise vehicle sprites in the background; the next frame picks
      // them up. Export awaits this explicitly before capturing.
      void applier.ensureIcons().then(() => {
        if (applierRef.current === applier) {
          applier.apply(sceneAt(proj, playheadRef.current));
        }
      });
    } catch (e) {
      setError(`Layer install failed: ${e}`);
    }
  }, []);

  // ---- react to project changes (stops / format / speed / geometry) ----
  useEffect(() => {
    if (!booted || !project) return;
    const map = mapRef.current;
    if (!map) return;

    // Only the notes changed (a drag, a colour, a new text): hand them to the
    // layers already on the map and redraw this frame.
    if (
      baseProject === lastBaseRef.current &&
      applierRef.current &&
      map.isStyleLoaded() &&
      applierRef.current.swapAnnotations(project)
    ) {
      const t = Math.min(playheadRef.current, project.format.durationMs);
      applierRef.current.apply(sceneAt(project, t));
      return;
    }
    lastBaseRef.current = baseProject;

    playingRef.current = false;
    setPlaying(false);
    // Clamp, don't reset. This effect fires on EVERY recompile, and since
    // regions, annotations, camera and audio all recompile the project, a
    // reset here throws the viewer back to the start of the video on every
    // slider nudge — you'd move the tilt to look at something and lose the
    // frame you were looking at. Replacing the trip outright (template,
    // import, library load) resets the playhead explicitly at its own call
    // site, which is where that decision belongs.
    const held = Math.min(playheadRef.current, project.format.durationMs);
    playheadRef.current = held;
    setPlayheadMs(held);

    let cancelled = false;
    const applyChange = () => {
      if (cancelled || mapRef.current !== map) return;
      map.resize();
      rebuildLayers();
    };

    if (map.isStyleLoaded()) {
      applyChange();
    } else {
      // The style can still be loading when a project change lands — most
      // often because road geometry arrived while tiles were in flight.
      // Waiting for idle rather than bailing out is essential: an early
      // return here silently drops the new geometry and the map keeps
      // showing the old arc forever, with no error and no retry.
      map.once('idle', applyChange);
    }

    return () => {
      cancelled = true;
      map.off('idle', applyChange);
    };
  }, [project, baseProject, booted, rebuildLayers]);

  /**
   * Appearance is applied imperatively rather than through the project,
   * because it describes the BASEMAP (someone else's layers) rather than our
   * scene. Re-applied on every style load too — setStyle resets label
   * visibility and drops the terrain source.
   */
  const applyAppearance = useCallback((next: MapAppearance) => {
    const map = mapRef.current;
    if (!map) return;
    try {
      // Show the basemap as the label switches want it, then hide it again
      // for a green screen, so the switches and the backdrop never fight.
      setBasemapHidden(map, false);
      applyLabelVisibility(map, next.labels);
      applyLabelDensity(map, next.labelDensity);
      applyLabelLanguage(map, next.labelLang);
      applyGrid(map, next.grid);
      applyProjection(map, next.projection);
      applyTerrain(map, next.terrain);
      // A full-frame key colour hides the basemap, and a sky would show up in the key.
      applySky(map, !hideBaseRef.current);
      setLayerCounts(countLabelLayers(map));
      if (hideBaseRef.current) setBasemapHidden(map, true);
    } catch {
      /* appearance is decorative — never break the editor */
    }
  }, []);

  useEffect(() => {
    if (!booted) return;
    const map = mapRef.current;
    if (!map) return;
    // Applied immediately and unconditionally. Deferring to 'idle' looks
    // safer but isn't: a map with unreachable tiles (a blocked DEM host, a
    // slow network) may never go idle, and every queued appearance change
    // would then be lost forever with no error. These calls are individually
    // guarded and no-op harmlessly if the style isn't ready yet — and
    // 'style.load' re-applies them anyway.
    applyAppearance(appearance);
  }, [appearance, booted, styleId, applyAppearance, backdrop, pip]);

  useEffect(() => {
    applyAppearanceRef.current = () => applyAppearance(appearance);
  }, [appearance, applyAppearance]);

  // The title band is left out on a key colour, so repaint the titles.
  useEffect(() => {
    if (booted) seek(playheadRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backdrop, pip, credit, styleId, extras.counter, extras.counterCorner, extras.units]);

  // ---- keep the URL in sync so the map is shareable ----
  useEffect(() => {
    if (!booted) return;
    const qs = new URLSearchParams(
      encodeState({ stops, legModes, appearance, camera, format, styleId, speed, res }),
    );
    const x = encodeExtras(
      {
        routeColor,
        titleColor: titleColor === DEFAULT_TITLE_COLOR ? undefined : titleColor,
        titleScrim: titleScrim === DEFAULT_TITLE_SCRIM ? undefined : titleScrim,
        pin,
        title,
        subtitle,
        outro,
        regions,
        annotations: annotations as unknown as AnnotationExtra[],
        travel: JSON.stringify(extras) === JSON.stringify(DEFAULT_EXTRAS) ? undefined : extras,
        stopDwells,
        legDurations,
        legLooks: stops.map((st) => (st.legVehicle || st.legColor ? { v: st.legVehicle, c: st.legColor } : null)),
      },
      { pin: DEFAULT_PIN, routeColor: DEFAULT_ROUTE_COLOR },
    );
    if (x) qs.set('x', x);
    if (backdrop !== 'map') qs.set('bg', backdrop);
    if (pip) qs.set('pip', pip);
    if (credit !== 'corner') qs.set('cr', credit);
    if (quality !== '720') qs.set('q', quality);
    if (fps !== 30) qs.set('fps', String(fps));
    if (bitrate !== 'standard') qs.set('br', bitrate);
    // Carry through params the editor doesn't own, so a dev/test link keeps
    // working after the first state sync.
    const incoming = new URLSearchParams(window.location.search);
    for (const key of ['styleUrl', 'styleAttribution', 'autotest', 'hd']) {
      const v = incoming.get(key);
      if (v !== null) qs.set(key, v);
    }
    window.history.replaceState(null, '', `?${qs}`);
    setCopied(false);
  }, [stops, legModes, appearance, camera, format, styleId, speed, res, booted, backdrop, pip, credit, quality, fps, bitrate, extras, stopDwells, legDurations, routeColor, titleColor, titleScrim, pin, title, subtitle, outro, regions, annotations]);


  const runAutotest = async (map: maplibregl.Map) => {
    try {
      const proj = projectRef.current!;
      if (!applierRef.current) rebuildLayers();
      const applier = applierRef.current;
      if (!applier) throw new Error('layers were never installed');
      const s = styleRef.current;
      const res = await exportVideo(map, applier, proj, {
        watermark: 'MAPMOTION',
        attribution: s.attribution,
        settleCapMs: s.settleCapMs,
      });
      const buf = new Uint8Array(await res.blob.arrayBuffer());
      let bin = '';
      for (let i = 0; i < buf.length; i += 0x8000) {
        bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      }
      window.__exportB64 = btoa(bin);
      window.__exportResult = {
        ok: true,
        codec: res.codec,
        ext: res.ext,
        frames: res.frames,
        wallMs: Math.round(res.wallMs),
        realtimeFactor: Math.round(res.realtimeFactor * 100) / 100,
        incompleteFrames: res.incompleteFrames,
        bytes: res.blob.size,
      };
    } catch (e) {
      window.__exportResult = { ok: false, error: String(e) };
    }
  };

  const switchStyle = async (id: string) => {
    const map = mapRef.current;
    if (!map || exporting) return;
    const def = extraStyle && id === extraStyle.id ? extraStyle : getStyle(id);
    track('style_changed', { style: def.id });
    styleRef.current = def;
    setStyleId(def.id);
    setStyleLoading(true);
    setError(null);
    setMapErrors([]);
    try {
      const resolved = await def.resolve();
      if (!map.isStyleLoaded()) {
        await new Promise<void>((r) => map.once('idle', () => r()));
      }
      map.setStyle(resolved as never);
    } catch (e) {
      setStyleLoading(false);
      setError(`Style "${def.label}" failed to load: ${e}`);
    }
  };

  const seek = (tMs: number) => {
    const proj = projectRef.current;
    const applier = applierRef.current;
    if (!proj || !applier) return;
    const clamped = Math.min(Math.max(tMs, 0), proj.format.durationMs);
    playheadRef.current = clamped;
    setPlayheadMs(clamped);
    const frame = sceneAt(proj, clamped);
    applier.apply(frame);
    paintOverlay(frame.titles, frameDimsRef.current.width, frameDimsRef.current.height, frame, clamped);
  };

  /**
   * Titles in the preview go through the SAME drawTitles() the exporter uses,
   * on a transparent canvas over the map — so what you see is what you get.
   */
  const paintOverlay = (
    titles: ReturnType<typeof sceneAt>['titles'],
    w: number,
    h: number,
    frame?: ReturnType<typeof sceneAt>,
    tMs?: number,
  ) => {
    const c = overlayRef.current;
    if (!c) return;
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    const proj = projectRef.current;
    const map = mapRef.current;
    if (frame && proj && map && tMs !== undefined) {
      // Map pixels to this overlay: the map's box, offset to its corner.
      const box = insetRef.current ?? { x: 0, y: 0, w, h };
      const kx = box.w / Math.max(1, proj.format.width);
      drawHud(
        ctx,
        proj,
        frame,
        tMs,
        w,
        h,
        (ll) => {
          const p = map.project(ll as [number, number]);
          return [box.x + p.x * kx, box.y + p.y * kx];
        },
        extrasRef.current,
        box,
        recapRef.current,
      );
    }
    drawTitles(ctx, titles, w, h, { scrim: backdropRef.current === 'map' });
    drawCredit(ctx, creditTextRef.current, {
      mode: creditRef.current,
      width: w,
      height: h,
      box: creditBoxRef.current,
      tMs,
      durationMs: proj?.format.durationMs,
    });
  };

  const togglePlay = () => {
    const proj = projectRef.current;
    if (!proj) return;
    // Watching the preview is the step between building and exporting; if
    // people export without ever playing, the preview isn't earning its place.
    trackOnce('preview_played', { duration_s: Math.round(proj.format.durationMs / 1000) });
    if (playingRef.current) {
      playingRef.current = false;
      setPlaying(false);
      cancelAnimationFrame(rafRef.current);
      audioPreviewRef.current?.stop();
      return;
    }
    playingRef.current = true;
    setPlaying(true);
    if (playheadRef.current >= proj.format.durationMs - 10) seek(0);
    // Start the music from the same instant. The audio then runs on its own
    // clock rather than being nudged every frame — chasing rAF with
    // AudioBufferSourceNode restarts is what makes web audio stutter.
    audioPreviewRef.current?.start(playheadRef.current, proj.format.durationMs);
    let last = performance.now();
    const tick = (now: number) => {
      if (!playingRef.current) return;
      const dt = now - last;
      last = now;
      const next = playheadRef.current + dt;
      if (next >= proj.format.durationMs) {
        seek(proj.format.durationMs);
        playingRef.current = false;
        setPlaying(false);
        audioPreviewRef.current?.stop();
        return;
      }
      seek(next);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  // Keep one preview player alive for the session; swapping its source is
  // cheaper than rebuilding the Web Audio graph, and creating a second
  // AudioContext per import would hit the browser's cap.
  useEffect(() => {
    if (!audioPreviewRef.current) audioPreviewRef.current = new AudioPreview(audio);
    else audioPreviewRef.current.setSource(audio);
  }, [audio]);

  useEffect(() => () => audioPreviewRef.current?.stop(), []);

  const handleAudioSource = (next: AudioSource | null) => {
    audioPreviewRef.current?.stop();
    setAudio(next);
    if (next) {
      trackOnce('project_edited', { via: 'audio' });
      track('audio_added', {
        // Duration and tempo, never the file name — that is the user's, and
        // it is usually the artist and title.
        duration_s: Math.round(next.track.durationMs / 1000),
        bpm: next.track.bpm,
        beats: next.track.beats.length,
        confidence: Math.round(next.analysis.confidence * 100) / 100,
      });
    }
  };

  const handleTrackChange = (t: AudioTrack) => {
    audioPreviewRef.current?.stop();
    setAudio((prev) => (prev ? { ...prev, track: t } : prev));
  };

  /**
   * Round every dwell and travel leg to a whole number of beats.
   *
   * Reads the durations back out of the COMPILED project rather than from
   * the options, so what gets quantised is what actually rendered — speed
   * multiplier, per-segment overrides and clamps already applied. Writing
   * the results into the same legDurations/stopDwells that Studio mode edits
   * means the result is inspectable and undoable, not a hidden mode.
   */
  const snapToBeat = () => {
    const proj = projectRef.current;
    const beats = audio?.track.beats;
    if (!proj || !beats?.length) return;
    // Prefer the estimator's sub-frame period; the median gap between beats
    // is quantised to analysis frames and drifts audibly over a long video.
    const period = audio?.track.periodMs ?? beatPeriodMs(beats);
    if (period === null) return;

    const { dwells, legs } = tripSegments(proj);
    // Legs get at least a whole beat; a half-beat flight is a blink.
    setStopDwells(quantiseDurations(dwells, period, { minBeats: 0.5 }));
    setLegDurations(quantiseDurations(legs, period, { minBeats: 1 }));
    // Trim the intro so the first cut lands on a beat rather than a fraction
    // of one after it — quantising fixes the rhythm but not the phase.
    setAudio((prev) =>
      prev
        ? { ...prev, track: { ...prev.track, offsetMs: Math.round(beats[0] ?? 0) } }
        : prev,
    );
    setMode('studio');
    track('beat_snapped', { bpm: audio?.track.bpm ?? null, segments: dwells.length + legs.length });
  };

  /**
   * Stretch or squeeze the trip to a set length (a 15-second Reel, or the
   * clip it goes over in CapCut), keeping each stop's and leg's share, and
   * optionally landing every cut on the beat. Like snapping, it writes the
   * Studio timings, so the result can be seen and changed.
   */
  const [fitSeconds, setFitSeconds] = useState(15);
  const [fitToBeat, setFitToBeat] = useState(true);
  const fitLength = (seconds = fitSeconds, onBeat = fitToBeat) => {
    const proj = projectRef.current;
    if (!proj) return;
    const beats = audio?.track.beats ?? [];
    const period = onBeat && beats.length ? (audio?.track.periodMs ?? beatPeriodMs(beats)) : null;
    const { dwells, legs } = tripSegments(proj);
    const f = fitToLength(dwells, legs, Math.round(seconds * 1000), { periodMs: period });
    setStopDwells(f.dwells);
    setLegDurations(f.legs);
    if (period) {
      setAudio((prev) => (prev ? { ...prev, track: { ...prev.track, offsetMs: Math.round(beats[0] ?? 0) } } : prev));
    }
    setMode('studio');
    track('length_fitted', { seconds, on_beat: !!period });
  };

  /**
   * Placement.
   *
   * The map is constructed with `interactive: false` — that is what makes
   * preview and export pixel-identical, since nothing can pan or zoom it
   * except the engine. So clicks can't come from MapLibre's own handlers.
   * Instead a transparent overlay sits over the preview and unprojects the
   * click itself, which keeps the map inert and still gives us coordinates.
   */
  const startPlacing = (kind: AnnotationKind) => {
    // Draw on a still frame: a playing preview moves the map under the pen.
    if (playingRef.current) togglePlay();
    const dur = projectRef.current?.format.durationMs ?? 0;
    const created = newAnnotation(kind);
    // Appear at the frame being drawn on, fully faded in, rather than at the
    // start of the video, where the camera is somewhere else.
    if (dur > 0) {
      created.enterAt = Math.max(0, (playheadRef.current - DEFAULT_ANNOTATION.enterDurationMs) / dur);
    }
    const next = [...annotations, created];
    setAnnotations(next);
    setPlacing(next.length - 1);
    setSelectedAnnotation(next.length - 1);
    setActivePanel('annotate');
    setDraft(null);
    trackOnce('annotation_added', { kind });
  };

  const cancelPlacing = () => {
    // An annotation that never got its clicks has no geometry and would sit
    // in the list doing nothing, so it goes with the cancellation.
    setAnnotations((prev) =>
      prev.filter(
        (a, i) =>
          i !== placing || a.coordinates.length >= (annotationSpec(a.kind)?.points ?? 1),
      ),
    );
    setPlacing(null);
    setDraft(null);
  };

  // Esc stops placing, as the hint over the map says. Subscribed once per
  // placing, through a ref: the panel's own Esc handler re-renders the page
  // mid-event, and a listener re-added on every render would be removed
  // before the browser got to it.
  const cancelPlacingRef = useRef(cancelPlacing);
  cancelPlacingRef.current = cancelPlacing;
  useEffect(() => {
    if (placing === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancelPlacingRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [placing]);

  /** A screen point in the overlay to a map coordinate. */
  const toLngLat = (clientX: number, clientY: number): LngLat | null => {
    const map = mapRef.current;
    const frame = containerRef.current;
    if (map == null || frame == null) return null;
    const rect = frame.getBoundingClientRect();
    // The preview is CSS-scaled, so screen pixels have to be divided back out
    // before unproject sees them — otherwise every placement lands short of
    // the cursor by a factor of the zoom-to-fit.
    const at = map.unproject([(clientX - rect.left) / scale, (clientY - rect.top) / scale]);
    return [at.lng, at.lat];
  };

  /** Add one point to the annotation being placed; finish it when it has all its points. */
  const addPoint = (coordinate: LngLat) => {
    if (placing === null) return;
    const target = annotations[placing];
    if (!target) return;
    const needed = annotationSpec(target.kind)?.points ?? 1;
    const coords = [...target.coordinates, coordinate].slice(-needed);
    setAnnotations(annotations.map((a, i) => (i === placing ? { ...target, coordinates: coords } : a)));
    if (coords.length >= needed) {
      setSelectedAnnotation(placing);
      setPlacing(null);
      setDraft(null);
      // Repaint the frame being drawn on, now with the finished shape.
      setTimeout(() => seek(playheadRef.current), 60);
    }
  };

  // Drawing a two-point shape: press, drag, release. A click without a drag
  // places one point at a time instead, and the outline follows the pointer
  // to the second one. Pointer events cover mouse, trackpad, pen and touch.
  const DRAG_PX = 6;
  const pointerRef = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const overlayPoint = (e: React.PointerEvent<HTMLDivElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const onPlacePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (placing === null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    const target = annotations[placing];
    if (target?.kind === 'path') {
      const at = overlayPoint(e);
      penRef.current = { overlay: [at], client: [[e.clientX, e.clientY]] };
      setDraft({ from: at, to: at, points: [at] });
      return;
    }
    const needed = target ? (annotationSpec(target.kind)?.points ?? 1) : 1;
    if (needed === 2) {
      const at = overlayPoint(e);
      // The first point is wherever this press starts, unless an earlier
      // click already set it.
      setDraft((d) => (d && target && target.coordinates.length === 1 ? { ...d, to: at } : { from: at, to: at }));
    }
  };
  const onPlacePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = pointerRef.current;
    if (p && p.id === e.pointerId && Math.hypot(e.clientX - p.x, e.clientY - p.y) > DRAG_PX) p.moved = true;
    const at = overlayPoint(e);
    const pen = penRef.current;
    if (pen && p && p.id === e.pointerId) {
      const last = pen.overlay[pen.overlay.length - 1]!;
      if (Math.hypot(at[0] - last[0], at[1] - last[1]) >= 2) {
        pen.overlay.push(at);
        pen.client.push([e.clientX, e.clientY]);
        setDraft({ from: pen.overlay[0]!, to: at, points: [...pen.overlay] });
      }
      return;
    }
    setDraft((d) => (d ? { ...d, to: at } : d));
  };
  const onPlacePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = pointerRef.current;
    pointerRef.current = null;
    if (!p || p.id !== e.pointerId || placing === null) return;
    const target = annotations[placing];
    if (!target) return;
    const pen = penRef.current;
    penRef.current = null;
    if (target.kind === 'path') {
      if (!pen || pen.overlay.length < 3) {
        setDraft(null);
        return; // a click, not a stroke: keep waiting for one
      }
      // Smooth out hand jitter, then pin the stroke to the map.
      const keep = simplifyIndices(pen.overlay, 1.5);
      let pts = keep.map((k) => pen.client[k]!);
      const first = pen.overlay[0]!;
      const last = pen.overlay[pen.overlay.length - 1]!;
      const span = Math.max(...pen.overlay.map((q) => Math.hypot(q[0] - first[0], q[1] - first[1])));
      // Ending near where you started closes the shape, so it can be filled.
      const closed = pts.length >= 4 && span > 30 && Math.hypot(last[0] - first[0], last[1] - first[1]) < Math.max(18, span * 0.15);
      if (closed && pts.length > 4) pts = pts.slice(0, -1);
      const coords = pts.map(([x, y]) => toLngLat(x, y)).filter((c): c is LngLat => !!c);
      if (coords.length < 2) return;
      setAnnotations(annotations.map((a, i) => (i === placing ? { ...target, coordinates: coords, closed } : a)));
      setSelectedAnnotation(placing);
      setPlacing(null);
      setDraft(null);
      setTimeout(() => seek(playheadRef.current), 60);
      return;
    }
    const needed = annotationSpec(target.kind)?.points ?? 1;
    const end = toLngLat(e.clientX, e.clientY);
    if (!end) return;
    if (needed === 2 && p.moved && target.coordinates.length === 0) {
      // A drag: both points at once.
      const start = toLngLat(p.x, p.y);
      if (!start) return;
      setAnnotations(annotations.map((a, i) => (i === placing ? { ...target, coordinates: [start, end] } : a)));
      setSelectedAnnotation(placing);
      setPlacing(null);
      setDraft(null);
      setTimeout(() => seek(playheadRef.current), 60);
      return;
    }
    addPoint(end);
  };

  // ---- editing notes on the map ----
  const updateNote = useCallback(
    (i: number, patch: Partial<AnnotationSetting>) =>
      setAnnotations((prev) => prev.map((a, j) => (j === i ? { ...a, ...patch } : a))),
    [],
  );
  // The frame on screen, so the editor only offers notes you can see.
  const noteFrame = useMemo(
    () => (project && annotations.length && !playing ? sceneAt(project, Math.min(playheadMs, project.format.durationMs)) : null),
    [project, playheadMs, annotations.length, playing],
  );
  const [imageAspects, setImageAspects] = useState<Record<string, number>>({});
  const imageAspect = useCallback(
    (url: string) => {
      if (!url) return 1;
      const known = imageAspects[url];
      if (known) return known;
      const img = new Image();
      img.onload = () => setImageAspects((m) => ({ ...m, [url]: img.naturalHeight / Math.max(1, img.naturalWidth) || 1 }));
      img.src = url;
      return 1;
    },
    [imageAspects],
  );

  /**
   * Render the video. The Export button calls it with no argument and uses
   * the format picked in the panel; the AI Director passes its own format.
   * Returns the result so the Director can report what was made, or null
   * when nothing was rendered.
   */
  const runExport = async (formatOverride?: ExportFormat): Promise<ExportResult | null> => {
    const map = mapRef.current;
    const applier = applierRef.current;
    const proj = projectRef.current;
    if (!map || !applier || !proj || exportingRef.current) return null;
    const exportFormat = formatOverride ?? exportFormatState;
    exportingRef.current = true;
    if (formatOverride) setExportFormat(formatOverride);
    playingRef.current = false;
    setPlaying(false);
    setExporting(true);
    setError(null);
    setResult(null);
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    setDownloadUrl(null);
    let finished: ExportResult | null = null;
    track('export_started', {
      format: exportFormat,
      duration_s: Math.round(proj.format.durationMs / 100) / 10,
      width: proj.format.width,
      height: proj.format.height,
      stops: stops.length,
      style: styleRef.current.id,
    });
    let restorePixelRatio: number | null = null;
    const abort = new AbortController();
    abortRef.current = abort;
    setExportNote(null);
    setEta(null);
    const startedAt = performance.now();
    try {
      const s = styleRef.current;
      const keyColour = keyName === 'map' ? undefined : CHROMA[keyName];
      // 4K needs an encoder that can take it; where the browser can't, the
      // video is saved at 1080p rather than failing.
      let scaleNow = outScale;
      if (quality === '2160' && exportFormat === 'video') {
        const big = scaledDims(format, 1, '2160');
        if (!(await canEncodeMp4(big.width, big.height, fps))) {
          scaleNow = scaledDims(format, 1, '1080').width / scaledDims(format, 1).width;
          setExportNote("This browser can't encode 4K video, so this one is saved at 1080p.");
        }
      }
      // 1080p and 4K: draw the map at more pixels for the length of the export.
      const cssW = map.getContainer().clientWidth || proj.format.width;
      if (scaleNow !== 1) {
        restorePixelRatio = map.getPixelRatio();
        map.setPixelRatio((proj.format.width * scaleNow) / cssW);
        applier.apply(sceneAt(proj, playheadRef.current));
      }
      const res = await exportVideo(map, applier, proj, {
        scale: scaleNow,
        signal: abort.signal,
        overlay: extras.counter || extras.popLabels || extras.clouds || (extras.recap && recapRef.current)
          ? (ctx, frame, tMs, w, h, place, box) => drawHud(ctx, proj, frame, tMs, w, h, place, extras, box, recapRef.current)
          : undefined,
        format: exportFormat,
        watermark: extras.noMark ? undefined : 'MAPMOTION',
        // On a green screen the basemap isn't in the video, so its credit
        // goes too; road routes still credit the OpenStreetMap data.
        attribution: creditText,
        credit,
        chroma: keyColour,
        bitrate,
        frame: inset ? { width: frameDims.width, height: frameDims.height, inset } : undefined,
        settleCapMs: s.settleCapMs,
        audio,
        onProgress: (done, total) => {
          setProgress(done / total);
          // Time left, from the pace so far (after a few frames, so the
          // first slow tile loads don't set a silly figure).
          if (done > 8) {
            const elapsed = performance.now() - startedAt;
            setEta({ frame: done, total, seconds: Math.round(((elapsed / done) * (total - done)) / 1000) });
          }
        },
      });
      finished = res;
      setResult(res);
      // Exposed for e2e: the outcome the user is shown, in a form a test can
      // assert on without scraping the DOM.
      window.__exportResult = { ...res, blob: undefined };
      const url = URL.createObjectURL(res.blob);
      setDownloadUrl(url);
      // Save it straight away too: the Download button stays for a second
      // copy, but nobody should have to find it to get their video.
      saveBlobUrl(url, downloadName(res.ext));
      // The one number that matters. `realtime_factor` is here because the
      // export-speed claim is a pricing argument and needs field evidence.
      track('export_completed', {
        format: exportFormat,
        codec: res.codec,
        audio: res.audio,
        frames: res.frames,
        bytes: res.blob.size,
        wall_s: Math.round(res.wallMs / 100) / 10,
        realtime_factor: Math.round(res.realtimeFactor * 100) / 100,
        // A count, not content. If this is routinely non-zero in the field it
        // means the default settle budget is wrong for real connections, and
        // that is not something reasoning from a localhost test server can
        // tell us.
        incomplete_frames: res.incompleteFrames,
      });
    } catch (e) {
      if (abort.signal.aborted) {
        setExportNote('Export cancelled.');
        return null;
      }
      setError(String(e));
      track('export_failed', {
        format: exportFormat,
        // Our own error strings and browser exceptions — never anything the
        // user typed. Truncated so a stack trace can't ride along.
        reason: String(e).slice(0, 120),
      });
    } finally {
      if (restorePixelRatio !== null) map.setPixelRatio(restorePixelRatio);
      abortRef.current = null;
      setEta(null);
      exportingRef.current = false;
      setExporting(false);
      seek(playheadRef.current);
    }
    return finished;
  };

  // Stops and legs must stay length-consistent: legs = stops - 1. Each
  // mutation below fixes up legModes in the same commit so the two never
  // disagree (a mismatch would silently mis-assign modes to legs).
  /**
   * Per-stop camera overrides are positional, so every mutation of `stops`
   * has to move them in step or a zoom set on Tokyo silently becomes a zoom
   * on whatever ends up in that slot.
   */
  const editStopZooms = (fn: (prev: (number | null)[]) => (number | null)[]) =>
    setCamera((prev) => {
      // Rotation and tilt saved from the map move with their stop too. They
      // are padded first, so an append lands on the right stop.
      const pad = (list: (number | null)[] | undefined) => {
        const out = [...(list ?? [])];
        while (out.length < stops.length) out.push(null);
        return out.slice(0, stops.length);
      };
      const next = { ...prev, stopZooms: fn(prev.stopZooms) };
      if (prev.stopBearings?.some((v) => v !== null)) next.stopBearings = fn(pad(prev.stopBearings));
      else delete next.stopBearings;
      if (prev.stopPitches?.some((v) => v !== null)) next.stopPitches = fn(pad(prev.stopPitches));
      else delete next.stopPitches;
      return next;
    });

  /** Save a view picked on the map (zoom, rotation, tilt) on one stop. */
  const setStopView = (i: number, view: { zoom: number; bearing: number; pitch: number } | null) => {
    setCamera((prev) => {
      const pad = (list: (number | null)[] | undefined) => {
        const out = [...(list ?? [])];
        while (out.length < stops.length) out.push(null);
        return out;
      };
      const zooms = pad(prev.stopZooms);
      const bearings = pad(prev.stopBearings);
      const pitches = pad(prev.stopPitches);
      if (view) zooms[i] = Math.round(view.zoom * 10) / 10;
      bearings[i] = view ? ((Math.round(view.bearing) % 360) + 360) % 360 : null;
      pitches[i] = view ? Math.round(view.pitch) : null;
      return { ...prev, stopZooms: zooms, stopBearings: bearings, stopPitches: pitches };
    });
    if (!view) return;
    track('stop_view_saved', { pitch: Math.round(view.pitch) });
    // Show the stop with its new view once the project has recompiled.
    const proj = projectRef.current;
    const arrive = i === 0 ? 0 : proj?.routes.find((r) => r.id === `route-${i}`)?.endMs ?? playheadRef.current;
    setTimeout(() => seek(arrive + (i === 0 ? 0 : 250)), 120);
  };

  /** Marker overrides are positional too, and move with their stop. */
  const editPinOverrides = (
    fn: (prev: (Partial<PinAppearance> | null)[]) => (Partial<PinAppearance> | null)[],
  ) => setPinOverrides(fn);

  const setStopZoom = (i: number, zoom: number | null) =>
    editStopZooms((prev) => {
      const next = [...prev];
      while (next.length < stops.length) next.push(null);
      next[i] = zoom;
      return next;
    });

  /** Add a stop at a point picked on the map, named from the nearest town. */
  const addStopAt = async (coordinate: LngLat) => {
    trackOnce('project_edited', { via: 'map' });
    const { name } = await nameForPoint(coordinate);
    setStops((prev) => [...prev, { name, coordinate }]);
    setLegModes((prev) => [...prev, 'air']);
    setTrackGeometries((prev) => [...prev, null]);
    setLegDurations((prev) => [...prev, null]);
    editStopZooms((prev) => [...prev, null]);
    editPinOverrides((prev) => [...prev, null]);
  };

  /** Move stop i to a new point; legs touching it lose any imported shape. */
  const moveStopTo = (i: number, coordinate: LngLat) => {
    trackOnce('project_edited', { via: 'drag' });
    setStops((prev) => prev.map((s, j) => (j === i ? { ...s, coordinate } : s)));
    setTrackGeometries((prev) => prev.map((g, j) => (j === i - 1 || j === i ? null : g)));
    setLegModes((prev) => prev.map((m, j) => ((j === i - 1 || j === i) && m === 'file' ? 'air' : m)));
  };

  /** Make stop i a waypoint (the route passes through) or a real stop again. */
  const setStopVia = (i: number, via: boolean) =>
    setStops((prev) =>
      prev.map((s, j) => {
        if (j !== i) return s;
        const { via: _old, ...rest } = s;
        return via ? { ...rest, via: true } : rest;
      }),
    );

  /** Vehicle, photo and colour of leg `leg`, stored on the stop it leaves. */
  const setLegLook = (leg: number, change: LegLookChange) => {
    trackOnce('project_edited', { via: 'leg-look' });
    setStops((prev) =>
      prev.map((s, j) => {
        if (j !== leg) return s;
        const next: TripStop = { ...s };
        if (change.legVehicle !== undefined) {
          if (change.legVehicle === 'auto') delete next.legVehicle;
          else next.legVehicle = change.legVehicle;
        }
        if (change.legColor !== undefined) {
          if (change.legColor === null) delete next.legColor;
          else next.legColor = change.legColor;
        }
        if (change.legPhoto !== undefined) {
          if (change.legPhoto === null) delete next.legPhoto;
          else next.legPhoto = change.legPhoto;
        }
        return next;
      }),
    );
  };

  const addStop = (hit: PlaceHit) => {
    // Once per session: the funnel step is "did they make it theirs at all",
    // not how many stops they added. Firing per keystroke would swamp it.
    trackOnce('project_edited', { via: 'search' });
    // Population is a proxy for "famous city vs obscure place" — it tells us
    // whether the bundled index is enough or people are reaching for the
    // long tail, without recording anywhere anyone actually searched for.
    track('place_searched', { has_population: hit.population > 0 });
    setStops((prev) => [...prev, { name: hit.name, coordinate: hit.coordinate }]);
    setLegModes((prev) => [...prev, 'air']);
    setTrackGeometries((prev) => [...prev, null]);
    setLegDurations((prev) => [...prev, null]);
    editStopZooms((prev) => [...prev, null]);
    editPinOverrides((prev) => [...prev, null]);
  };

  const removeStop = (i: number) => {
    setStops((prev) => prev.filter((_, j) => j !== i));
    editStopZooms((prev) => prev.filter((_, j) => j !== i));
    editPinOverrides((prev) => prev.filter((_, j) => j !== i));
    // Dropping a stop removes the leg that led into it (or out of it, for
    // the first stop).
    const leg = Math.max(0, i - 1);
    setLegModes((prev) => prev.filter((_, j) => j !== leg));
    setTrackGeometries((prev) => prev.filter((_, j) => j !== leg));
    setLegDurations((prev) => prev.filter((_, j) => j !== leg));
    setStopDwells((prev) => prev.filter((_, j) => j !== i));
    setSelected(null);
  };

  const moveStop = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= stops.length) return;
    setStops((prev) => {
      const next = [...prev];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });
    editStopZooms((prev) => {
      const next = [...prev];
      while (next.length < stops.length) next.push(null);
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });
    editPinOverrides((prev) => {
      const next = [...prev];
      while (next.length < stops.length) next.push(null);
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });
    // Reordering changes which places each leg connects, so modes no longer
    // describe the same journey. Reset the two touched legs to flight rather
    // than silently keeping a 'drive' that now spans an ocean.
    const touched = [Math.min(i, j) - 1, Math.min(i, j)];
    setLegModes((prev) => {
      const next = [...prev];
      for (const leg of touched) {
        if (leg >= 0 && leg < next.length) next[leg] = 'air';
      }
      return next;
    });
    setTrackGeometries((prev) => {
      const next = [...prev];
      for (const leg of touched) {
        if (leg >= 0 && leg < next.length) next[leg] = null;
      }
      return next;
    });
    setSelected(null);
  };

  /**
   * Importing replaces the trip: the file's own path becomes a single leg
   * between its endpoints. Files that carry only waypoints (no track) become
   * ordinary stops instead.
   */
  const importGpx = (t: ImportedTrack) => {
    trackOnce('project_edited', { via: 'import' });
    track('track_imported', {
      points: t.track.length,
      waypoints: t.waypoints.length,
    });
    if (t.track.length >= 2) {
      const start = t.track[0]!;
      const end = t.track[t.track.length - 1]!;
      setStops([
        { name: t.waypoints[0]?.name ?? 'Start', coordinate: start },
        { name: t.waypoints[t.waypoints.length - 1]?.name ?? t.name ?? 'Finish', coordinate: end },
      ]);
      setLegModes(['file']);
      setTrackGeometries([t.track]);
      setLegDurations([null]);
      setStopDwells([]);
    } else if (t.waypoints.length >= 2) {
      setStops(t.waypoints.map((w) => ({ ...w })));
      setLegModes(t.waypoints.slice(1).map(() => 'air' as LegMode));
      setTrackGeometries(t.waypoints.slice(1).map(() => null));
      setLegDurations(t.waypoints.slice(1).map(() => null));
      setStopDwells([]);
    }
    // A fresh trip means the old positional overrides describe nothing.
    editStopZooms(() => []);
    editPinOverrides(() => []);
    playheadRef.current = 0;
    setPlayheadMs(0);
  };

  /**
   * A folder of photos becomes the whole project: stops in the order they
   * were taken, and each stop's marker is the photograph itself.
   *
   * Replaces rather than appends. Someone dropping their holiday folder is
   * starting a project, not adding to the Bangkok-Tokyo demo, and merging the
   * two would produce a trip nobody took.
   */
  const importTimeline = (pick: TimelinePick) => {
    setStops(pick.stops);
    const legs = Math.max(0, pick.stops.length - 1);
    setLegModes(Array.from({ length: legs }, (_, i) => (pick.legModes[i] ?? 'air') as LegMode));
    setTrackGeometries(Array.from({ length: legs }, () => null));
    setLegDurations(Array.from({ length: legs }, () => null));
    setStopDwells([]);
    editStopZooms(() => []);
    editPinOverrides(() => []);
    setSelected(null);
    playheadRef.current = 0;
    setPlayheadMs(0);
    if (pick.recap) {
      setExtras((x) => ({ ...x, recap: true }));
      setTitle(`My ${pick.year ?? new Date().getFullYear()} in travel`);
    }
    trackOnce('project_edited', { via: 'timeline' });
    track('timeline_imported', { stops: pick.stops.length, recap: pick.recap });
  };

  const importPhotoTrip = (result: ImportedPhotos) => {
    setStops(result.stops.map((s) => ({ ...s, coordinate: [...s.coordinate] as LngLat })));
    const legs = Math.max(0, result.stops.length - 1);
    setLegModes(Array.from({ length: legs }, () => 'air' as LegMode));
    setTrackGeometries(Array.from({ length: legs }, () => null));
    setLegDurations(Array.from({ length: legs }, () => null));
    setStopDwells([]);
    editStopZooms(() => []);
    editPinOverrides(() =>
      result.thumbnails.map((url) =>
        url ? { style: 'image' as const, imageUrl: url } : null,
      ),
    );
    setSelected(null);
    playheadRef.current = 0;
    setPlayheadMs(0);
    trackOnce('project_edited', { via: 'photos' });
    track('photos_imported', {
      // Counts only — never a file name, a coordinate or a place name.
      photos: result.summary.total,
      located: result.summary.located,
      no_gps: result.summary.noGps,
      heic: result.summary.heic,
      stops: result.stops.length,
    });
  };

  /** Everything a saved project, a project file or an undo step holds. */
  const collectProject = (name: string): NewProject => ({
    name,
    stops,
    legModes,
    trackGeometries,
    legDurations,
    stopDwells,
    appearance,
    camera,
    pin,
    format,
    styleId,
    speed,
    title,
    subtitle,
    outro,
    routeColor,
    titleColor,
    titleScrim,
    backdrop,
    pip,
    credit,
    quality,
    fps,
    bitrate,
    travel: extras,
    regions,
    annotations: annotations as unknown as AnnotationExtra[],
  });

  const handleSave = (name: string) => {
    track('project_saved', { stops: stops.length });
    const rec = saveProject(collectProject(name));
    setSavedAs(rec ? name : null);
    setError(rec ? null : 'Could not save — browser storage is unavailable or full.');
    setLibraryKey((n) => n + 1);
  };

  /** Put a saved state back: a library project, a project file or an undo step. */
  const applySnapshot = (p: NewProject, { resetPlayhead = true }: { resetPlayhead?: boolean } = {}) => {
    setStops(p.stops.map((x) => ({ ...x, coordinate: [...x.coordinate] as LngLat })));
    setLegModes([...p.legModes]);
    setTrackGeometries(p.trackGeometries?.map((g) => (g ? [...g] : null)) ?? []);
    setLegDurations(p.legDurations ? [...p.legDurations] : []);
    setStopDwells(p.stopDwells ? [...p.stopDwells] : []);
    if (p.appearance) setAppearance(p.appearance);
    // Older saves predate camera settings; fall back rather than crash.
    setCamera(p.camera ? { ...DEFAULT_CAMERA, ...p.camera } : DEFAULT_CAMERA);
    if (p.pin) setPin(p.pin);
    setSelected(null);
    setFormat(p.format);
    setSpeed(p.speed);
    setTitle(p.title ?? '');
    setSubtitle(p.subtitle ?? '');
    setOutro(!!p.outro);
    setRouteColor(p.routeColor ?? DEFAULT_ROUTE_COLOR);
    setBackdrop(p.backdrop ?? 'map');
    setPip(p.pip ?? null);
    setCredit(p.credit ?? 'corner');
    setQuality(p.quality ?? '720');
    setExtras({ ...DEFAULT_EXTRAS, ...(p.travel ?? {}) });
    setFps(p.fps ?? 30);
    setBitrate(p.bitrate ?? 'standard');
    setTitleColor(p.titleColor ?? DEFAULT_TITLE_COLOR);
    setTitleScrim(p.titleScrim ?? DEFAULT_TITLE_SCRIM);
    setRegions(p.regions ? p.regions.map((r) => ({ ...r, selection: [...r.selection] })) : []);
    setAnnotations(p.annotations ? (p.annotations as unknown as AnnotationSetting[]).map((x) => ({ ...x, coordinates: x.coordinates.map((c) => [...c] as LngLat) })) : []);
    if (resetPlayhead) {
      playheadRef.current = 0;
      setPlayheadMs(0);
    }
    if (p.styleId && p.styleId !== styleRef.current.id) void switchStyle(p.styleId);
  };

  const handleLoad = (p: SavedProject) => {
    applySnapshot(p);
    setSavedAs(p.name);
  };

  // ---- Undo and redo ----
  // Every settled edit (400 ms without another) becomes one step. Restoring
  // a step changes the state too, so that change is recognised and skipped.
  const history = useRef<{ past: string[]; present: string | null; future: string[]; restoring: string | null }>({
    past: [],
    present: null,
    future: [],
    restoring: null,
  });
  const [historyTick, setHistoryTick] = useState(0);
  useEffect(() => {
    if (!booted) return;
    const t = setTimeout(() => {
      const snap = JSON.stringify(collectProject(''));
      const h = history.current;
      if (snap === h.present) {
        // The restored step has settled: the next change is a new edit.
        h.restoring = null;
        return;
      }
      if (h.restoring !== null) {
        h.present = snap;
        h.restoring = null;
      } else {
        if (h.present !== null) h.past.push(h.present);
        if (h.past.length > 60) h.past.shift();
        h.present = snap;
        h.future = [];
      }
      setHistoryTick((n) => n + 1);
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booted, stops, legModes, trackGeometries, legDurations, stopDwells, appearance, camera, pin, format, styleId, speed, title, subtitle, outro, routeColor, titleColor, titleScrim, backdrop, pip, credit, quality, fps, bitrate, extras, regions, annotations]);
  const step = (dir: -1 | 1) => {
    const h = history.current;
    const from = dir < 0 ? h.past : h.future;
    const to = dir < 0 ? h.future : h.past;
    const target = from.pop();
    if (target === undefined || h.present === null) return;
    to.push(h.present);
    h.present = target;
    h.restoring = target;
    applySnapshot(JSON.parse(target) as NewProject, { resetPlayhead: false });
    setHistoryTick((n) => n + 1);
  };
  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'z') {
        e.preventDefault();
        stepRef.current(e.shiftKey ? 1 : -1);
      } else if (k === 'y') {
        e.preventDefault();
        stepRef.current(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  void historyTick;
  const canUndo = history.current.past.length > 0;
  const canRedo = history.current.future.length > 0;

  // ---- Project files ----
  const saveProjectFile = () => {
    const name = (title || savedAs || 'MapMotion trip').trim();
    const blob = new Blob([JSON.stringify({ app: 'mapmotion', version: 1, project: collectProject(name) }, null, 1)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    saveBlobUrl(url, `${name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'trip'}.mapmotion.json`);
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    track('project_file_saved', { stops: stops.length });
  };
  const openProjectFile = async (file: File) => {
    try {
      const json = JSON.parse(await file.text()) as { app?: string; project?: NewProject };
      const p = json?.project;
      const ok =
        json?.app === 'mapmotion' &&
        p &&
        Array.isArray(p.stops) &&
        p.stops.length >= 2 &&
        p.stops.every((st) => typeof st?.name === 'string' && Array.isArray(st.coordinate) && st.coordinate.every((n) => typeof n === 'number' && Number.isFinite(n))) &&
        Array.isArray(p.legModes);
      if (!ok) throw new Error('bad');
      applySnapshot({ ...p, format: p.format in FORMATS ? p.format : '16x9', speed: Number(p.speed) || 1 });
      setSavedAs(p.name ?? null);
      setError(null);
      track('project_file_opened', { stops: p.stops.length });
    } catch {
      setError("That file isn't a MapMotion project file.");
    }
  };

  const applyTemplate = (id: string) => {
    const tpl = getTemplate(id);
    if (!tpl) return;
    trackOnce('project_edited', { via: 'template' });
    // Template ids are ours, not user content — safe to send verbatim, and
    // knowing which one people start from is the cheapest content signal
    // we have.
    track('template_applied', { template: id });
    setStops(tpl.stops.map((x) => ({ ...x, coordinate: [...x.coordinate] as LngLat })));
    setLegModes([...tpl.legModes]);
    setTrackGeometries(tpl.legModes.map(() => null));
    setLegDurations(tpl.legModes.map(() => null));
    setStopDwells([]);
    editStopZooms(() => []);
    editPinOverrides(() => []);
    setSelected(null);
    setFormat(tpl.format);
    setSpeed(tpl.speed);
    setTitle(tpl.label);
    setSubtitle('');
    playheadRef.current = 0;
    setPlayheadMs(0);
    if (tpl.styleId !== styleId) void switchStyle(tpl.styleId);
  };

  const setLegMode = (leg: number, mode: LegMode) =>
    setLegModes((prev) => {
      const next = [...prev];
      while (next.length < stops.length - 1) next.push('air');
      next[leg] = mode;
      return next;
    });

  const dims = scaledDims(format, res, quality);
  const dur = project?.format.durationMs ?? 1;

  const segments = project ? tripSegments(project) : { dwells: [], legs: [] };

  const header = (
    <>
      <h1 style={{ margin: 0, fontSize: 16, letterSpacing: -0.2 }}>Mapmotion</h1>
      <div style={{ display: 'flex', gap: 4 }}>
        {(['quick', 'studio'] as const).map((m) => (
          <button
            key={m}
            data-testid={`mode-${m}`}
            onClick={() => setMode(m)}
            style={{
              ...btn,
              padding: '4px 10px',
              fontSize: 11,
              textTransform: 'capitalize',
              background: mode === m ? '#e8590c' : '#1c2a42',
              borderColor: mode === m ? '#e8590c' : '#34496b',
            }}
          >
            {m}
          </button>
        ))}
      </div>
      <LanguagePicker style={{ marginLeft: 'auto' }} />
      <button
        data-testid="copy-link"
        onClick={() => {
          void navigator.clipboard?.writeText(location.href);
          track('link_copied', { stops: stops.length, style: styleId });
          setCopied(true);
        }}
        style={{ ...btn, padding: '5px 11px', fontSize: 12 }}
      >
        {copied ? 'Link copied ✓' : 'Share link'}
      </button>
      <button
        data-testid="director-toggle"
        aria-controls="director-drawer"
        aria-expanded={directorOpen}
        onClick={() => setDirectorChoice(!directorOpen)}
        title={directorOpen ? 'Hide the AI Director' : 'Ask the AI Director'}
        style={{
          ...btn,
          padding: '5px 11px',
          fontSize: 12,
          background: directorOpen ? '#c2410c' : '#1c2a42',
          borderColor: directorOpen ? '#c2410c' : '#34496b',
        }}
      >
        🎬 {directorOpen ? 'AI Director' : <><span className="director-ask-word">Ask the </span>Director</>}
      </button>
    </>
  );

  // ---- AI Director ----
  // The agent network's site actions call these through window.__mapmotion
  // (lib/director.ts). They use the same setters as the panels above, so a
  // change the Director makes is an ordinary edit the visitor can see and
  // adjust. Each Director change first saves a snapshot for Undo.
  type DirectorSnapshot = {
    stops: TripStop[];
    legModes: LegMode[];
    trackGeometries: (LngLat[] | null)[];
    legDurations: (number | null)[];
    stopDwells: (number | null)[];
    pinOverrides: (Partial<PinAppearance> | null)[];
    camera: CameraSettings;
    appearance: MapAppearance;
    format: FormatId;
    speed: number;
    styleId: string;
    title: string;
    subtitle: string;
    outro: boolean;
  };
  const directorHistoryRef = useRef<DirectorSnapshot[]>([]);
  const [proposals, setProposals] = useState<DirectorProposal[]>([]);
  const proposalSeqRef = useRef(0);
  const [reviewChanges, setReviewChanges] = useState(true);
  useEffect(() => {
    if (window.localStorage.getItem(REVIEW_KEY) === 'off') setReviewChanges(false);
  }, []);
  const toggleReview = (on: boolean) => {
    setReviewChanges(on);
    window.localStorage.setItem(REVIEW_KEY, on ? 'on' : 'off');
  };
  const directorVersionRef = useRef(0);
  const directorApiRef = useRef<DirectorApi | null>(null);

  const directorSnapshot = (): DirectorSnapshot => ({
    stops: stops.map((s) => ({ ...s, coordinate: [...s.coordinate] as LngLat })),
    legModes: [...legModes],
    trackGeometries: trackGeometries.map((g) => (g ? [...g] : null)),
    legDurations: [...legDurations],
    stopDwells: [...stopDwells],
    pinOverrides: [...pinOverrides],
    camera: { ...camera, stopZooms: [...camera.stopZooms] },
    appearance: { ...appearance, labels: { ...appearance.labels } },
    format,
    speed,
    styleId,
    title,
    subtitle,
    outro,
  });

  const rememberForUndo = () => {
    directorHistoryRef.current = [...directorHistoryRef.current, directorSnapshot()].slice(-20);
    directorVersionRef.current += 1;
    playheadRef.current = 0;
    setPlayheadMs(0);
  };

  const availableStyleIds = (extraStyle ? [extraStyle, ...STYLES] : STYLES).map((s) => s.id);
  const lookOptions = {
    styleIds: availableStyleIds,
    formats: Object.keys(FORMATS),
    zoomPresets: ZOOM_PRESETS.map((z) => z.id),
    bearingModes: BEARING_MODES.map((b) => b.id),
  };

  const directorState = (): Record<string, unknown> => {
    const proj = projectRef.current;
    const legs = Math.max(0, stops.length - 1);
    const shareUrl = `${window.location.origin}${window.location.pathname}${window.location.search}`;
    return {
      version: directorVersionRef.current,
      stops: stops.map((s, i) => ({
        index: i + 1,
        name: s.name,
        lng: s.coordinate[0],
        lat: s.coordinate[1],
      })),
      legs: Array.from({ length: legs }, (_, i) => ({
        leg: i + 1,
        from: stops[i]?.name,
        to: stops[i + 1]?.name,
        mode: legModes[i] ?? 'air',
        route: legStatuses[i] ?? 'idle',
      })),
      look: {
        styleId,
        format,
        speed,
        zoomPreset: camera.zoomPreset,
        bearingMode: camera.bearingMode,
        orbit: camera.orbit,
        arc: Math.round(camera.arc * 100) / 100,
        globe: appearance.projection === 'globe',
        pitch: appearance.pitch,
      },
      titles: { title, subtitle, outro },
      videoSeconds: proj ? Math.round(proj.format.durationMs / 100) / 10 : 0,
      size: proj ? `${proj.format.width}x${proj.format.height}` : null,
      soundtrack: audio
        ? { loaded: true, beatsFound: audio.track.beats?.length ?? 0 }
        : { loaded: false },
      exporting,
      lastExport: result
        ? { file: result.ext, seconds: Math.round(result.wallMs / 100) / 10, bytes: result.blob.size }
        : null,
      undoAvailable: directorHistoryRef.current.length > 0,
      reviewChanges,
      waitingForVisitor: proposals.map((x) => ({ id: x.id, kind: x.change.kind, summary: x.lines })),
      shareUrl,
      options: {
        styles: (extraStyle ? [extraStyle, ...STYLES] : STYLES).map((s) => ({ id: s.id, label: s.label })),
        formats: Object.entries(FORMATS).map(([id, f]) => ({ id, label: f.label })),
        legModes: DIRECTOR_MODES.map((m) => ({
          id: m,
          label: TRAVEL_MODES.find((t) => t.id === m)?.label ?? m,
        })),
        zoomPresets: ZOOM_PRESETS.map((z) => ({ id: z.id, label: z.label, hint: z.hint })),
        bearingModes: BEARING_MODES.map((b) => ({ id: b.id, label: b.label })),
      },
    };
  };

  const directorExportCheck = (input: unknown): Record<string, unknown> | DirectorRefusal => {
    const fmt = asRecord(input).format ?? 'video';
    if (fmt !== 'video' && fmt !== 'gif') {
      return { ok: false, reason: 'format must be "video" or "gif".', field: 'format' };
    }
    const proj = projectRef.current;
    if (!proj) return { ok: false, reason: 'The trip needs at least two stops before it can be exported.' };
    if (exportingRef.current || exporting) return { ok: false, reason: 'An export is already running.' };
    if (!mapRef.current || !ready) return { ok: false, reason: 'The map is still loading. Try again in a moment.' };
    return {
      ok: true,
      format: fmt,
      stops: stops.map((s) => s.name).join(' → '),
      seconds: Math.round(proj.format.durationMs / 100) / 10,
      size: `${proj.format.width}x${proj.format.height}`,
      styleId,
    };
  };

  // A Director change is applied by one of these. With review on (the
  // default, as the spec asks that a write is shown before it runs), the
  // Director only proposes; these run when the visitor presses Apply.
  const applyChange = (change: DirectorChange, remember = true): Record<string, unknown> => {
    if (remember) rememberForUndo();
    trackOnce('project_edited', { via: 'director' });
    if (change.kind === 'trip') {
      const { stops: next, legModes: modes } = change.trip;
      setStops(next);
      setLegModes(modes);
      setTrackGeometries(modes.map(() => null));
      setLegDurations(modes.map(() => null));
      setStopDwells([]);
      editStopZooms(() => []);
      editPinOverrides(() => []);
      setSelected(null);
      return {
        ok: true,
        applied: true,
        stops: next.map((x) => x.name),
        legModes: modes,
        note: 'The trip is on the map. Road legs fetch their route in the background.',
      };
    }
    if (change.kind === 'look') {
      const p = change.look;
      if (p.format) setFormat(p.format as FormatId);
      if (p.speed !== undefined) setSpeed(p.speed);
      if (
        p.zoomPreset !== undefined ||
        p.bearingMode !== undefined ||
        p.orbit !== undefined ||
        p.arc !== undefined
      ) {
        setCamera((prev) => ({
          ...prev,
          zoomPreset: p.zoomPreset ?? prev.zoomPreset,
          bearingMode: (p.bearingMode as CameraSettings['bearingMode']) ?? prev.bearingMode,
          orbit: p.orbit ?? prev.orbit,
          arc: p.arc ?? prev.arc,
        }));
      }
      if (p.globe !== undefined || p.pitch !== undefined) {
        setAppearance((prev) => ({
          ...prev,
          projection: p.globe === undefined ? prev.projection : p.globe ? 'globe' : 'mercator',
          pitch: p.pitch ?? prev.pitch,
        }));
      }
      if (p.styleId && p.styleId !== styleId) void switchStyle(p.styleId);
      return { ok: true, applied: true, changed: p };
    }
    const p = change.titles;
    if (p.title !== undefined) setTitle(p.title);
    if (p.subtitle !== undefined) setSubtitle(p.subtitle);
    if (p.outro !== undefined) setOutro(p.outro);
    return { ok: true, applied: true, changed: p };
  };

  const proposeOrApply = (change: DirectorChange): Record<string, unknown> => {
    if (!reviewChanges) return applyChange(change);
    const id = `p${++proposalSeqRef.current}`;
    const proposal: DirectorProposal = { id, change, lines: describeChange(change, styleLabel) };
    // A newer proposal of the same kind replaces the one waiting.
    setProposals((prev) => [...prev.filter((x) => x.change.kind !== change.kind), proposal]);
    setDirectorChoice((prev) => (prev === false ? true : prev));
    return {
      ok: true,
      proposed: true,
      proposalId: id,
      summary: proposal.lines,
      note: 'Shown to the visitor in the Director panel. Nothing changes until they press Apply. Do not say it is on the map yet.',
    };
  };

  const applyProposal = (id: string) => {
    const p = proposals.find((x) => x.id === id);
    if (!p) return;
    applyChange(p.change);
    setProposals((prev) => prev.filter((x) => x.id !== id));
  };
  const applyAllProposals = () => {
    // Trip first, so the look and titles land on the new trip.
    const order = { trip: 0, look: 1, titles: 2 } as const;
    // One Undo takes them all back.
    if (proposals.length) rememberForUndo();
    [...proposals]
      .sort((a, b) => order[a.change.kind] - order[b.change.kind])
      .forEach((p) => applyChange(p.change, false));
    setProposals([]);
  };
  const discardProposal = (id: string) => setProposals((prev) => prev.filter((x) => x.id !== id));
  const styleLabel = (id: string) =>
    (extraStyle ? [extraStyle, ...STYLES] : STYLES).find((x) => x.id === id)?.label ?? id;

  directorApiRef.current = {
    version: 1,
    getState: directorState,
    searchPlaces: async (query, limit) => {
      const q = typeof query === 'string' ? query.trim() : '';
      if (q.length < 2) return { ok: false, reason: 'Search for at least two characters.', field: 'query' };
      const n = Math.min(8, Math.max(1, Number(limit) || 5));
      const res = await fetch(`/api/geocode?q=${encodeURIComponent(q.slice(0, 120))}&limit=${n}`);
      if (!res.ok) throw new Error(`Place search answered ${res.status}`);
      const body = (await res.json()) as { results?: PlaceHit[] };
      return {
        ok: true,
        results: (body.results ?? []).slice(0, n).map((h) => ({
          name: h.name,
          detail: h.country,
          lng: h.coordinate[0],
          lat: h.coordinate[1],
        })),
      };
    },
    setTrip: (input) => {
      if (exporting) return { ok: false, reason: 'Wait for the export to finish first.' };
      const raw = asRecord(input);
      const checked = checkTripPlan({
        stops: Array.isArray(raw.stops) ? (raw.stops as TripPlanInput['stops']) : (undefined as never),
        legModes: raw.legModes as string[] | undefined,
      });
      if (!checked.ok) return checked;
      return proposeOrApply({ kind: 'trip', trip: { stops: checked.stops, legModes: checked.legModes } });
    },
    setLook: (input) => {
      if (exporting) return { ok: false, reason: 'Wait for the export to finish first.' };
      const checked = checkLook(asRecord(input) as LookInput, lookOptions);
      if (!checked.ok) return checked;
      return proposeOrApply({ kind: 'look', look: checked.patch });
    },
    setTitles: (input) => {
      if (exporting) return { ok: false, reason: 'Wait for the export to finish first.' };
      const checked = checkTitles(asRecord(input) as TitlesInput);
      if (!checked.ok) return checked;
      return proposeOrApply({ kind: 'titles', titles: checked.patch });
    },
    snapToBeat: () => {
      if (!audio) {
        return {
          ok: false,
          reason: 'No soundtrack is loaded. The visitor adds their own music file in the Sound panel first.',
        };
      }
      if (!audio.track.beats?.length) {
        return { ok: false, reason: 'No beat was found in the soundtrack, so there is nothing to snap to.' };
      }
      if (!projectRef.current) return { ok: false, reason: 'The trip needs at least two stops first.' };
      rememberForUndo();
      snapToBeat();
      return { ok: true, note: 'Every leg and pause now lasts a whole number of beats.' };
    },
    playPreview: () => {
      const proj = projectRef.current;
      if (!proj || !applierRef.current) return { ok: false, reason: 'The map is still loading.' };
      if (exporting) return { ok: false, reason: 'An export is running.' };
      seek(0);
      if (!playingRef.current) togglePlay();
      return { ok: true, playing: true, seconds: Math.round(proj.format.durationMs / 100) / 10 };
    },
    undo: () => {
      if (exporting) return { ok: false, reason: 'Wait for the export to finish first.' };
      const prev = directorHistoryRef.current.at(-1);
      if (!prev) return { ok: false, reason: 'There is no Director change to undo.' };
      directorHistoryRef.current = directorHistoryRef.current.slice(0, -1);
      directorVersionRef.current += 1;
      setStops(prev.stops);
      setLegModes(prev.legModes);
      setTrackGeometries(prev.trackGeometries);
      setLegDurations(prev.legDurations);
      setStopDwells(prev.stopDwells);
      setPinOverrides(prev.pinOverrides);
      setCamera(prev.camera);
      setAppearance(prev.appearance);
      setFormat(prev.format);
      setSpeed(prev.speed);
      setTitle(prev.title);
      setSubtitle(prev.subtitle);
      setOutro(prev.outro);
      setSelected(null);
      if (prev.styleId !== styleId) void switchStyle(prev.styleId);
      return { ok: true, restored: prev.stops.map((s) => s.name) };
    },
    checkExport: directorExportCheck,
    exportVideo: async (input) => {
      const checked = directorExportCheck(input);
      if (checked.ok === false) return checked;
      const check = checked as { format: ExportFormat; seconds: number; size: string };
      // Start the render and return at once. A render takes about as long
      // as the video plays, longer than one chat message may wait, and the
      // page shows its own progress bar and Download button. The Director
      // reads the outcome later from getState().exporting / lastExport.
      void runExport(check.format);
      return {
        ok: true,
        started: true,
        format: check.format,
        seconds: check.seconds,
        size: check.size,
        note: 'Rendering has started in the browser. The Export panel shows progress, and a Download button when it is done.',
      };
    },
  };

  useEffect(() => installDirectorApi(directorApiRef), []);

  const panels = [
    {
      id: 'trip',
      label: 'Trip',
      glyph: '🗺',
      hint: 'Stops, routes and imports',
      badge: stops.length || null,
      content: (
        <>
          <div style={{ marginBottom: 12 }}>
            <Label>Start from a template</Label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              {TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  data-testid={`template-${tpl.id}`}
                  onClick={() => applyTemplate(tpl.id)}
                  title={tpl.blurb}
                  disabled={exporting}
                  style={{ ...btn, padding: '5px 10px', fontSize: 11, borderRadius: 999 }}
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>
          <PlaceSearch onPick={addStop} />
          <button
            data-testid="place-on-map"
            onClick={() => {
              setPlacing(null);
              setStopPlacing((v) => !v);
              if (playingRef.current) togglePlay();
            }}
            disabled={exporting}
            aria-pressed={stopPlacing}
            style={{ ...btn, marginTop: 6, width: '100%', fontSize: 12, borderColor: stopPlacing ? '#20c997' : undefined }}
          >
            {stopPlacing ? '✓ Placing stops on the map: click Done when finished' : '📍 Place or move stops on the map'}
          </button>
          <PhotoImport onImport={importPhotoTrip} disabled={exporting} />
          <TrackImport onImport={importGpx} />
          <TimelineImport onImport={importTimeline} disabled={exporting} />
          <StopList
            stops={stops}
            legModes={legModes}
            legStatuses={legStatuses}
            legMetrics={legMetrics}
            stopZooms={camera.stopZooms}
            stopBearings={camera.stopBearings}
            stopPitches={camera.stopPitches}
            onClearView={(i) => setStopView(i, null)}
            autoZooms={autoZooms}
            onRemove={removeStop}
            onMove={moveStop}
            onSetLegMode={setLegMode}
            onSetStopZoom={setStopZoom}
            onSetVia={setStopVia}
            onSetLook={setLegLook}
            routeColor={routeColor}
          />
        </>
      ),
    },
    {
      id: 'style',
      label: 'Style',
      glyph: '🎨',
      hint: 'Markers, basemap and labels',
      content: (
        <>
          <div style={{ marginBottom: 14 }}>
            <Label>Route</Label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
              <ColorPicker
                testId="route-color"
                label="Route colour"
                value={routeColor}
                disabled={exporting}
                onChange={setRouteColor}
                showValue
              />
              <span style={{ opacity: 0.55, fontSize: 11 }}>Line and vehicle colour</span>
            </div>
          </div>
          <div style={{ marginBottom: 14 }} data-testid="travel-extras">
            <Label>Travel extras</Label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <input
                data-testid="extra-vehicle"
                type="checkbox"
                checked={extras.vehicle}
                disabled={exporting}
                onChange={(e) => setExtras((x) => ({ ...x, vehicle: e.target.checked }))}
              />
              Plane, car, train or ship moving along the route
            </label>
            {extras.vehicle && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, margin: '4px 0 0 22px' }}>
                <span style={{ opacity: 0.6, minWidth: 44 }}>Size {extras.vehicleSize.toFixed(1)}×</span>
                <input
                  data-testid="extra-vehicle-size"
                  type="range"
                  min={0.6}
                  max={2}
                  step={0.1}
                  value={extras.vehicleSize}
                  disabled={exporting}
                  onChange={(e) => setExtras((x) => ({ ...x, vehicleSize: Number(e.target.value) }))}
                  style={{ flex: 1 }}
                />
              </div>
            )}
            {extras.vehicle && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, margin: '4px 0 0 22px' }}>
                <input
                  data-testid="extra-vehicle-3d"
                  type="checkbox"
                  checked={extras.vehicle3d === true}
                  disabled={exporting}
                  onChange={(e) => setExtras((x) => ({ ...x, vehicle3d: e.target.checked }))}
                />
                3D vehicles that turn and tilt with the camera
              </label>
            )}
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginTop: 6 }}>
              <input
                data-testid="extra-counter"
                type="checkbox"
                checked={extras.counter}
                disabled={exporting}
                onChange={(e) => setExtras((x) => ({ ...x, counter: e.target.checked }))}
              />
              Distance and travel time counter
            </label>
            {extras.counter && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, margin: '4px 0 0 22px' }}>
                {CORNERS.map((c) => (
                  <button
                    key={c}
                    data-testid={`counter-${c}`}
                    aria-label={`Counter ${{ tl: 'top left', tr: 'top right', bl: 'bottom left', br: 'bottom right' }[c]}`}
                    aria-pressed={extras.counterCorner === c}
                    onClick={() => setExtras((x) => ({ ...x, counterCorner: c }))}
                    disabled={exporting}
                    style={{ ...btn, width: 28, padding: '3px 0', fontSize: 12, background: extras.counterCorner === c ? '#e8590c' : '#1c2a42', borderColor: extras.counterCorner === c ? '#e8590c' : '#34496b' }}
                  >
                    {{ tl: '↖', tr: '↗', bl: '↙', br: '↘' }[c]}
                  </button>
                ))}
                {(['km', 'mi'] as const).map((u) => (
                  <button
                    key={u}
                    data-testid={`units-${u}`}
                    aria-pressed={extras.units === u}
                    onClick={() => setExtras((x) => ({ ...x, units: u }))}
                    disabled={exporting}
                    style={{ ...btn, marginLeft: u === 'km' ? 8 : 0, padding: '3px 8px', fontSize: 11, background: extras.units === u ? '#e8590c' : '#1c2a42', borderColor: extras.units === u ? '#e8590c' : '#34496b' }}
                  >
                    {u}
                  </button>
                ))}
              </div>
            )}
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginTop: 6 }}>
              <input
                data-testid="extra-pop-labels"
                type="checkbox"
                checked={extras.popLabels}
                disabled={exporting}
                onChange={(e) => setExtras((x) => ({ ...x, popLabels: e.target.checked }))}
              />
              Place names that pop in at each stop
            </label>
            <p style={{ fontSize: 10, opacity: 0.45, margin: '5px 0 0' }}>
              Road legs use the router's distance and driving time; flights, trains and boats use typical speeds.
            </p>
          </div>
          <div style={{ marginBottom: 14 }}>
            <Label>Sky</Label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <input data-testid="extra-clouds" type="checkbox" checked={!!extras.clouds} disabled={exporting}
                onChange={(e) => setExtras((x) => ({ ...x, clouds: e.target.checked }))} />
              Clouds drifting over the map
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginTop: 4 }}>
              <input data-testid="extra-flight-shadow" type="checkbox" checked={!!extras.flightShadow} disabled={exporting}
                onChange={(e) => setExtras((x) => ({ ...x, flightShadow: e.target.checked }))} />
              Lift flights off the map with a shadow
            </label>
          </div>
          <div style={{ marginBottom: 14 }} data-testid="recap-panel">
            <Label>Year recap</Label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <input
                data-testid="recap-toggle"
                type="checkbox"
                checked={!!extras.recap}
                disabled={exporting}
                onChange={(e) => {
                  const on = e.target.checked;
                  setExtras((x) => ({ ...x, recap: on }));
                  if (on && !title.trim()) setTitle(`My ${new Date().getFullYear()} in travel`);
                }}
              />
              Count countries with their flags, and end on a card with the totals
            </label>
            {extras.recap && (
              <div style={{ margin: '6px 0 0 22px', display: 'grid', gap: 5, fontSize: 11 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input data-testid="recap-lightup" type="checkbox" checked={extras.recapLightUp !== false} disabled={exporting}
                    onChange={(e) => setExtras((x) => ({ ...x, recapLightUp: e.target.checked }))} />
                  Countries light up as the route reaches them
                </label>
                {extras.recapLightUp !== false && (
                  <div style={{ display: 'flex', gap: 4, marginLeft: 20 }}>
                    {(['pastel', 'single'] as const).map((pal) => (
                      <button key={pal} data-testid={`recap-palette-${pal}`} aria-pressed={(extras.recapPalette ?? 'pastel') === pal} disabled={exporting}
                        onClick={() => setExtras((x) => ({ ...x, recapPalette: pal }))}
                        style={{ ...btn, padding: '2px 8px', fontSize: 11, background: (extras.recapPalette ?? 'pastel') === pal ? '#e8590c' : '#1c2a42' }}>
                        {pal === 'pastel' ? 'A colour each' : 'Route colour'}
                      </button>
                    ))}
                  </div>
                )}
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input data-testid="recap-card" type="checkbox" checked={extras.recapCard !== false} disabled={exporting}
                    onChange={(e) => setExtras((x) => ({ ...x, recapCard: e.target.checked }))} />
                  Closing card: distance, countries, share of the world, flights
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input data-testid="recap-board" type="checkbox" checked={!!extras.recapBoard} disabled={exporting}
                    onChange={(e) => setExtras((x) => ({ ...x, recapBoard: e.target.checked }))} />
                  Departures-board numbers
                </label>
                <div style={{ opacity: 0.6, marginTop: 2 }}>
                  Your own numbers (leave blank to count from the map):
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {([
                    ['recapKm', extras.units === 'mi' ? 'km (shown in mi)' : 'km'],
                    ['recapCountries', 'countries'],
                    ['recapFlights', 'flights'],
                    ['recapPlaces', 'places'],
                  ] as const).map(([key, label]) => (
                    <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                      <input
                        data-testid={`recap-${key}`}
                        type="number"
                        min={0}
                        inputMode="numeric"
                        value={extras[key] ?? ''}
                        placeholder={key === 'recapKm' ? String(Math.round((recapData?.totals.meters ?? 0) / 1000)) : String(recapData?.totals[{ recapCountries: 'countries', recapFlights: 'flights', recapPlaces: 'places' }[key as 'recapCountries'] as 'countries'] ?? '')}
                        disabled={exporting}
                        onChange={(e) => {
                          const v = e.target.value === '' ? null : Number(e.target.value);
                          setExtras((x) => ({ ...x, [key]: v === null || !Number.isFinite(v) ? null : v }));
                        }}
                        style={{ width: 62, background: '#111c2e', color: '#e6edf5', border: '1px solid #34496b', borderRadius: 4, fontSize: 11, padding: '2px 4px' }}
                      />
                      {label}
                    </label>
                  ))}
                </div>
                {recapData && (
                  <div data-testid="recap-summary" style={{ opacity: 0.6 }}>
                    This trip reaches {recapData.visits.length} {recapData.visits.length === 1 ? 'country' : 'countries'}.
                  </div>
                )}
              </div>
            )}
          </div>
          <div style={{ marginBottom: 14 }}>
            <Label>Hold the last frame</Label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11 }}>
              <input
                data-testid="hold-end"
                type="range"
                min={0}
                max={10}
                step={0.5}
                value={extras.holdEnd ?? 0}
                disabled={exporting}
                onChange={(e) => setExtras((x) => ({ ...x, holdEnd: Number(e.target.value) }))}
                style={{ flex: 1 }}
              />
              <span style={{ minWidth: 34 }}>{(extras.holdEnd ?? 0).toFixed(1)} s</span>
            </div>
          </div>
          <div>
            <Label>Marker style</Label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {PIN_STYLES.map((ps) => (
                <button
                  key={ps.id}
                  data-testid={`pin-${ps.id}`}
                  onClick={() => setPin({ ...pin, style: ps.id })}
                  title={ps.hint}
                  disabled={exporting}
                  style={{
                    ...btn,
                    padding: '4px 9px',
                    fontSize: 11,
                    borderRadius: 999,
                    background: pin.style === ps.id ? '#e8590c' : '#1c2a42',
                    borderColor: pin.style === ps.id ? '#e8590c' : '#34496b',
                  }}
                >
                  {ps.label}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
              <ColorPicker
                testId="pin-color"
                label="Pin colour"
                value={pin.color}
                disabled={exporting}
                onChange={(color) => setPin((p) => ({ ...p, color }))}
              />
              {pin.style === 'emoji' && (
                <input
                  data-testid="pin-emoji-input"
                  value={pin.emoji ?? ''}
                  onChange={(e) => setPin({ ...pin, emoji: e.target.value.slice(0, 4) })}
                  placeholder="📍"
                  disabled={exporting}
                  style={{ ...inputStyle, width: 60, textAlign: 'center' }}
                />
              )}
              <input
                data-testid="pin-size"
                type="range"
                min={0.4}
                max={3}
                step={0.1}
                value={pin.size}
                disabled={exporting}
                onChange={(e) => setPin({ ...pin, size: Number(e.target.value) })}
                style={{ flex: 1 }}
              />
              <span style={{ fontSize: 10, opacity: 0.55, minWidth: 26 }}>{pin.size.toFixed(1)}×</span>
            </div>
            {pin.showLabel && (
              <div data-testid="stop-names" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 11 }}>
                <span style={{ opacity: 0.6 }}>Names</span>
                <input
                  data-testid="label-size"
                  type="range"
                  min={0.6}
                  max={2.5}
                  step={0.1}
                  value={pin.labelSize ?? 1}
                  disabled={exporting}
                  aria-label="Stop name size"
                  onChange={(e) => setPin({ ...pin, labelSize: Number(e.target.value) })}
                  style={{ width: 90 }}
                />
                <ColorPicker
                  testId="label-color"
                  label="Stop name colour"
                  value={pin.labelColor ?? styleRef.current.markerTextColor}
                  alpha={false}
                  onChange={(c) => setPin({ ...pin, labelColor: c })}
                />
                {(['regular', 'bold', 'italic'] as const).map((f) => (
                  <button
                    key={f}
                    data-testid={`label-font-${f}`}
                    aria-pressed={(pin.labelFont ?? 'regular') === f}
                    disabled={exporting}
                    onClick={() => setPin({ ...pin, labelFont: f })}
                    style={{ ...btn, padding: '2px 8px', fontSize: 11, fontWeight: f === 'bold' ? 700 : 400, fontStyle: f === 'italic' ? 'italic' : 'normal', background: (pin.labelFont ?? 'regular') === f ? '#e8590c' : '#1c2a42' }}
                  >
                    {f === 'regular' ? 'Regular' : f === 'bold' ? 'Bold' : 'Italic'}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div style={{ marginTop: 16 }}>
            <Label>Map style</Label>
            <select
              value={styleId}
              onChange={(e) => void switchStyle(e.target.value)}
              disabled={exporting}
              style={{ ...btn, width: '100%', padding: '8px 10px' }}
            >
              {(extraStyle ? [extraStyle, ...STYLES] : STYLES).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <AppearancePanel
            appearance={appearance}
            onChange={setAppearance}
            layerCounts={layerCounts}
            disabled={exporting}
          />
        </>
      ),
    },
    {
      id: 'camera',
      label: 'Camera',
      glyph: '🎥',
      hint: 'Framing, arc, tilt, rotation',
      content: (
        <CameraPanel
          camera={camera}
          onChange={(next) => {
            // Once per session, and with the setting names only — sliders
            // fire continuously and per-tick events would drown the funnel.
            trackOnce('camera_changed', { preset: next.zoomPreset, mode: next.bearingMode });
            setCamera(next);
          }}
          pitch={appearance.pitch}
          onPitchChange={(deg) => setAppearance((a) => ({ ...a, pitch: deg }))}
          disabled={exporting}
        />
      ),
    },
    {
      id: 'regions',
      label: 'Regions',
      glyph: '▣',
      hint: 'Highlight countries and groups',
      badge: regions.length || null,
      content: (
        <RegionPanel
          regions={regions}
          onChange={(next) => {
            const added = next.length > regions.length ? next[next.length - 1] : null;
            if (added) trackOnce('region_added', { count: next.length });
            setRegions(next);
            if (added) {
              // A highlight fades in from its entrance, so at playhead 0 a
              // newly added one is invisible — you'd add it and see nothing
              // change. Move the preview to just past its entrance so the
              // result of the click is the thing you're looking at.
              const dur = projectRef.current?.format.durationMs ?? 0;
              const target = Math.min(dur, added.enterAt * dur + 900);
              // One tick, so the recompiled project is in place first.
              setTimeout(() => seek(target), 120);
            }
          }}
          disabled={exporting}
        />
      ),
    },
    {
      id: 'annotate',
      label: 'Notes',
      glyph: '✎',
      hint: 'Text, arrows and shapes on the map',
      badge: annotations.length || null,
      content: (
        <AnnotatePanel
          annotations={annotations}
          onChange={setAnnotations}
          placing={placing}
          onStartPlacing={startPlacing}
          onCancelPlacing={cancelPlacing}
          selected={selectedAnnotation}
          onSelect={setSelectedAnnotation}
          disabled={exporting}
        />
      ),
    },
    {
      id: 'audio',
      label: 'Audio',
      glyph: '♪',
      hint: 'Soundtrack and beat snapping',
      badge: audio ? '•' : null,
      content: (
        <AudioPanel
          source={audio}
          onSource={handleAudioSource}
          onTrackChange={handleTrackChange}
          onSnapToBeat={snapToBeat}
          playheadMs={playheadMs}
          videoDurationMs={project?.format.durationMs ?? 1}
          disabled={exporting}
        />
      ),
    },
    {
      id: 'titles',
      label: 'Titles',
      glyph: 'T',
      hint: 'Opening and closing cards',
      badge: title ? '•' : null,
      content: (
        <div>
          <Label>Title card</Label>
          <input
            data-testid="title-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Video title (optional)"
            disabled={exporting}
            style={inputStyle}
          />
          <input
            data-testid="subtitle-input"
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder="Subtitle"
            disabled={exporting || !title}
            style={{ ...inputStyle, marginTop: 5 }}
          />
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 11,
              opacity: title ? 0.8 : 0.4,
              marginTop: 6,
            }}
          >
            <input
              data-testid="outro-toggle"
              type="checkbox"
              checked={outro}
              disabled={exporting || !title}
              onChange={(e) => setOutro(e.target.checked)}
            />
            Repeat as an end card
          </label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 10, fontSize: 11, opacity: title ? 1 : 0.4 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ColorPicker
                testId="title-color"
                label="Title text colour"
                value={titleColor}
                disabled={exporting || !title}
                onChange={setTitleColor}
              />
              Text
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ColorPicker
                testId="title-scrim"
                label="Title band colour"
                value={titleScrim}
                disabled={exporting || !title}
                onChange={setTitleScrim}
              />
              Band behind the text
            </span>
          </div>
        </div>
      ),
    },
    {
      id: 'output',
      label: 'Output',
      glyph: '⤓',
      hint: 'Format, speed and saved projects',
      content: (
        <>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginBottom: 12 }}>
            <input
              data-testid="no-mark"
              type="checkbox"
              checked={!extras.noMark}
              disabled={exporting}
              onChange={(e) => setExtras((x) => ({ ...x, noMark: !e.target.checked }))}
            />
            Small MapMotion mark in the corner of the video
          </label>
          <div data-testid="credit-panel" style={{ marginBottom: 14 }}>
            <Label>Map credit</Label>
            <div style={{ display: 'flex', gap: 6 }}>
              {([
                ['corner', 'Small on map'],
                ['end', 'At the end'],
                ['off', 'Off'],
              ] as const).map(([m, label]) => (
                <button
                  key={m}
                  data-testid={`credit-${m}`}
                  aria-pressed={credit === m}
                  disabled={exporting}
                  onClick={() => setCredit(m)}
                  style={{ ...btn, flex: 1, padding: '7px 4px', fontSize: 12, background: credit === m ? '#e8590c' : '#1c2a42', borderColor: credit === m ? '#e8590c' : '#34496b' }}
                >
                  {label}
                </button>
              ))}
            </div>
            <p data-testid="credit-note" style={{ fontSize: 10, opacity: 0.55, margin: '5px 0 0' }}>
              {credit === 'corner'
                ? 'A small line along the bottom of the map.'
                : credit === 'end'
                  ? 'Shown on the last 2.5 seconds instead of throughout.'
                  : 'Left out of the video. The map data still needs a credit, so put this in your post or description:'}
            </p>
            {credit === 'off' && (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 5 }}>
                <code data-testid="credit-copy-text" style={{ fontSize: 10, flex: 1, background: '#0e1628', border: '1px solid #223', borderRadius: 6, padding: '5px 7px' }}>
                  {CREDIT_FOR_DESCRIPTION}
                </code>
                <button
                  data-testid="credit-copy"
                  onClick={() => void navigator.clipboard?.writeText(CREDIT_FOR_DESCRIPTION)}
                  style={{ ...btn, padding: '5px 9px', fontSize: 11 }}
                >
                  Copy
                </button>
              </div>
            )}
          </div>
          <div style={{ marginBottom: 14 }}>
            <Label>Layout</Label>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                data-testid="layout-full"
                aria-pressed={!pip}
                onClick={() => setPip(null)}
                disabled={exporting}
                style={{ ...btn, flex: 1, padding: '7px 4px', fontSize: 12, background: !pip ? '#e8590c' : '#1c2a42', borderColor: !pip ? '#e8590c' : '#34496b' }}
              >
                Full frame
              </button>
              <button
                data-testid="layout-corner"
                aria-pressed={!!pip}
                onClick={() => setPip((p) => p ?? 'tr')}
                disabled={exporting}
                title="A small map card in a corner, over a key colour, to sit on top of your travel clip"
                style={{ ...btn, flex: 1, padding: '7px 4px', fontSize: 12, background: pip ? '#e8590c' : '#1c2a42', borderColor: pip ? '#e8590c' : '#34496b' }}
              >
                Corner map
              </button>
            </div>
            {pip && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 7, fontSize: 11 }}>
                <span style={{ opacity: 0.6 }}>Corner</span>
                {CORNERS.map((c) => (
                  <button
                    key={c}
                    data-testid={`corner-${c}`}
                    aria-pressed={pip === c}
                    aria-label={{ tl: 'Top left', tr: 'Top right', bl: 'Bottom left', br: 'Bottom right' }[c]}
                    title={{ tl: 'Top left', tr: 'Top right', bl: 'Bottom left', br: 'Bottom right' }[c]}
                    onClick={() => setPip(c)}
                    disabled={exporting}
                    style={{ ...btn, width: 30, padding: '4px 0', fontSize: 13, background: pip === c ? '#e8590c' : '#1c2a42', borderColor: pip === c ? '#e8590c' : '#34496b' }}
                  >
                    {{ tl: '↖', tr: '↗', bl: '↙', br: '↘' }[c]}
                  </button>
                ))}
                <span style={{ opacity: 0.5, marginLeft: 4 }}>
                  {inset ? `${inset.w}×${inset.h} map` : ''}
                </span>
              </div>
            )}
          </div>
          <div style={{ marginBottom: 14 }}>
            <Label>Background</Label>
            <div style={{ display: 'flex', gap: 6 }}>
              {(
                [
                  ['map', 'Map'],
                  ['green', 'Green screen'],
                  ['blue', 'Blue screen'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  data-testid={`backdrop-${id}`}
                  aria-pressed={backdrop === id}
                  onClick={() => setBackdrop(id)}
                  disabled={exporting || (!!pip && id === 'map')}
                  title={
                    id === 'map'
                      ? pip
                        ? 'A corner map sits on a key colour'
                        : 'The route over the map'
                      : `Only the route, pins and labels, over solid ${id} to key out in CapCut`
                  }
                  style={{
                    ...btn,
                    flex: 1,
                    padding: '7px 4px',
                    fontSize: 12,
                    background: keyName === id ? '#e8590c' : '#1c2a42',
                    borderColor: keyName === id ? '#e8590c' : '#34496b',
                    opacity: pip && id === 'map' ? 0.4 : 1,
                  }}
                >
                  {id !== 'map' && (
                    <span
                      aria-hidden="true"
                      style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 2, marginRight: 5, background: CHROMA[id], verticalAlign: 'baseline' }}
                    />
                  )}
                  {label}
                </button>
              ))}
            </div>
            {keyName !== 'map' && (
              <details data-testid="capcut-howto" open style={{ fontSize: 11, marginTop: 8, lineHeight: 1.5, opacity: 0.85 }}>
                <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Use it in CapCut</summary>
                <ol style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  <li>Export, then put your travel clip on the timeline.</li>
                  <li>
                    Phone: tap <b>Overlay</b> → <b>Add overlay</b> and pick this video. Desktop: drag it onto a track
                    above your clip.
                  </li>
                  <li>
                    Select it, open <b>Cutout</b> or <b>Remove BG</b> (desktop: <b>Video</b> → <b>Remove BG</b>), then{' '}
                    <b>Chroma key</b>.
                  </li>
                  <li>
                    Pick the {keyName} with the colour picker and raise <b>Intensity</b> until it's gone. Leave{' '}
                    <b>Shadow</b> low.
                  </li>
                  <li>Drag and pinch the map layer to place it.</li>
                </ol>
                <p style={{ margin: '6px 0 0', opacity: 0.7 }}>
                  {pip
                    ? `The map stays in its card and everything around it is ${keyName}.`
                    : 'The map itself is left out.'}{' '}
                  Edges are kept hard so no {keyName} rim is left around text. Use blue if your route or pins are green.
                  Colours under 50% opacity drop out with the background.
                </p>
              </details>
            )}
          </div>
          <div>
            <Label>Format</Label>
            <div style={{ display: 'flex', gap: 6 }}>
              {(Object.keys(FORMATS) as FormatId[]).map((f) => (
                <button
                  key={f}
                  data-testid={`format-${f}`}
                  onClick={() => setFormat(f)}
                  disabled={exporting}
                  style={{
                    ...btn,
                    flex: 1,
                    padding: '7px 4px',
                    fontSize: 12,
                    background: f === format ? '#e8590c' : '#1c2a42',
                    borderColor: f === format ? '#e8590c' : '#34496b',
                  }}
                >
                  {f.replace('x', ':')}
                </button>
              ))}
            </div>
            <p style={{ fontSize: 11, opacity: 0.45, margin: '5px 0 0' }}>
              {FORMATS[format].label} · {dims.width}×{dims.height} · {fps} fps
              {res !== 1 && ` · draft ${Math.round(res * 100)}%`}
            </p>
            <div style={{ marginTop: 10 }}>
              <div style={{ fontSize: 11, opacity: 0.55, marginBottom: 5 }}>CapCut presets · 1080p, high bitrate MP4</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                {(
                  [
                    ['9x16', 30],
                    ['9x16', 60],
                    ['16x9', 30],
                    ['16x9', 60],
                  ] as const
                ).map(([f, r]) => {
                  const on = format === f && quality === '1080' && fps === r && bitrate === 'high' && exportFormat === 'video';
                  return (
                    <button
                      key={`${f}-${r}`}
                      data-testid={`preset-${f}-${r}`}
                      aria-pressed={on}
                      disabled={exporting}
                      onClick={() => {
                        setFormat(f);
                        setQuality('1080');
                        setFps(r);
                        setBitrate('high');
                        setExportFormat('video');
                        setRes(1);
                      }}
                      style={{ ...btn, flex: 1, padding: '6px 4px', fontSize: 11, background: on ? '#e8590c' : '#1c2a42', borderColor: on ? '#e8590c' : '#34496b' }}
                    >
                      {f === '9x16' ? '9:16 · 1080×1920' : '16:9 · 1920×1080'} · {r} fps
                    </button>
                  );
                })}
              </div>
              <div style={{ display: 'flex', gap: 5, marginTop: 8, alignItems: 'center', fontSize: 11 }}>
                <span style={{ opacity: 0.55, width: 62 }}>Size</span>
                {(['720', '1080', '2160'] as const).map((q) => (
                  <button key={q} data-testid={`quality-${q}`} aria-pressed={quality === q} disabled={exporting} onClick={() => setQuality(q)} style={{ ...btn, flex: 1, padding: '6px 4px', fontSize: 11, background: quality === q ? '#e8590c' : '#1c2a42', borderColor: quality === q ? '#e8590c' : '#34496b' }}>
                    {q === '2160' ? '4K' : `${q}p`}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 5, marginTop: 5, alignItems: 'center', fontSize: 11 }}>
                <span style={{ opacity: 0.55, width: 62 }}>Frame rate</span>
                {([25, 30, 50, 60] as const).map((r) => (
                  <button key={r} data-testid={`fps-${r}`} aria-pressed={fps === r} disabled={exporting} onClick={() => setFps(r)} style={{ ...btn, flex: 1, padding: '6px 4px', fontSize: 11, background: fps === r ? '#e8590c' : '#1c2a42', borderColor: fps === r ? '#e8590c' : '#34496b' }}>
                    {r}
                  </button>
                ))}
                <span style={{ opacity: 0.55 }}>fps</span>
              </div>
              <div style={{ display: 'flex', gap: 5, marginTop: 5, alignItems: 'center', fontSize: 11 }}>
                <span style={{ opacity: 0.55, width: 62 }}>Bitrate</span>
                {(
                  [
                    ['standard', 'Standard'],
                    ['high', 'High, for editing'],
                  ] as const
                ).map(([b, label]) => (
                  <button key={b} data-testid={`bitrate-${b}`} aria-pressed={bitrate === b} disabled={exporting} onClick={() => setBitrate(b)} style={{ ...btn, flex: 1, padding: '6px 4px', fontSize: 11, background: bitrate === b ? '#e8590c' : '#1c2a42', borderColor: bitrate === b ? '#e8590c' : '#34496b' }}>
                    {label}
                  </button>
                ))}
              </div>
              <p data-testid="export-estimate" style={{ fontSize: 10, opacity: 0.5, margin: '6px 0 0', lineHeight: 1.45 }}>
                MP4 about {Math.round((bitrateFor(dims.width, dims.height, fps, bitrate) * (dur / 1000)) / 8 / 1e5) / 10} MB
                {quality !== '720' || fps > 30
                  ? ` · renders about ${Math.max(1, Math.round(((dims.width * dims.height) / (1280 * 720)) * (fps / 30)))}× slower than 720p at 30 fps`
                  : ''}
                {exportFormat === 'gif' ? ' · GIF stays at 12 fps' : ''}
              </p>
            </div>
          </div>
          <div data-testid="fit-length" style={{ marginTop: 14 }}>
            <Label>Fit to a clip length</Label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center', fontSize: 11 }}>
              {[10, 15, 30, 60].map((n) => (
                <button
                  key={n}
                  data-testid={`fit-${n}`}
                  disabled={exporting || !project}
                  onClick={() => {
                    setFitSeconds(n);
                    fitLength(n);
                  }}
                  style={{ ...btn, padding: '5px 9px', fontSize: 11 }}
                >
                  {n} s
                </button>
              ))}
              <input
                data-testid="fit-seconds"
                type="number"
                min={2}
                max={600}
                step={0.5}
                value={fitSeconds}
                disabled={exporting}
                onChange={(e) => setFitSeconds(Math.max(2, Math.min(600, Number(e.target.value) || 0)))}
                aria-label="Clip length in seconds"
                style={{ ...inputStyle, width: 64, padding: '4px 6px', fontSize: 12 }}
              />
              <button data-testid="fit-apply" disabled={exporting || !project} onClick={() => fitLength()} style={{ ...btn, padding: '5px 10px', fontSize: 11 }}>
                Fit
              </button>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, marginTop: 6, opacity: audio?.track.beats.length ? 0.85 : 0.45 }}>
              <input
                data-testid="fit-beat"
                type="checkbox"
                checked={fitToBeat && !!audio?.track.beats.length}
                disabled={exporting || !audio?.track.beats.length}
                onChange={(e) => setFitToBeat(e.target.checked)}
              />
              {audio?.track.beats.length
                ? `Land every stop on the beat (${audio.track.bpm} BPM)`
                : 'Add a soundtrack in Audio to land every stop on the beat'}
            </label>
            <p style={{ fontSize: 10, opacity: 0.45, margin: '5px 0 0' }}>
              Now {(dur / 1000).toFixed(1)} s. Each stop and leg keeps its share of the time; fine-tune them in Studio.
            </p>
          </div>

          <div style={{ marginTop: 16 }}>
            <Label>Speed · {speed.toFixed(1)}×</Label>
            <input
              data-testid="speed-slider"
              type="range"
              min={0.5}
              max={2.5}
              step={0.1}
              value={speed}
              disabled={exporting}
              onChange={(e) => setSpeed(Number(e.target.value))}
              style={{ width: '100%' }}
            />
          </div>

          <ProjectLibrary
            onLoad={handleLoad}
            onSave={handleSave}
            currentName={title || savedAs || ''}
            reloadKey={libraryKey}
          />
          <div style={{ display: 'flex', gap: 6, marginTop: 8 }} data-testid="project-file">
            <button data-testid="save-file" onClick={saveProjectFile} disabled={exporting || !project} style={{ ...btn, flex: 1, fontSize: 11 }}>
              ⤓ Save as a file
            </button>
            <label style={{ ...btn, flex: 1, fontSize: 11, textAlign: 'center', cursor: 'pointer' }}>
              ⤒ Open a file
              <input
                data-testid="open-file"
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void openProjectFile(f);
                }}
              />
            </label>
          </div>
          <p style={{ fontSize: 10, opacity: 0.45, margin: '5px 0 0' }}>
            A project file keeps everything, photos and imported tracks included, so you can move it to another device.
          </p>
        </>
      ),
    },
  ];

  const stage = (
    <div ref={previewRef} style={{ minWidth: 0 }}>
      <div
        data-testid="preview-frame"
        style={{
          position: 'relative',
          width: dims.width * scale,
          height: dims.height * scale,
          maxWidth: '100%',
          // A vertical format leaves slack on both sides; hugging the left
          // edge looks like a bug rather than a choice.
          marginInline: narrow ? 'auto' : undefined,
          overflow: 'hidden',
          borderRadius: 8,
          border: '1px solid #223',
          background: keyName === 'map' ? undefined : CHROMA[keyName],
        }}
      >
        {/* The map's own box: the whole frame, or the corner card. Notes,
            drawing and the credit live inside it, so their positions are
            the map's. */}
        <div
          data-testid="map-box"
          style={{
            position: 'absolute',
            left: (inset?.x ?? 0) * scale,
            top: (inset?.y ?? 0) * scale,
            width: mapDims.width * scale,
            height: mapDims.height * scale,
            overflow: 'hidden',
            borderRadius: inset ? inset.radius * scale : 0,
            boxShadow: inset ? `0 0 0 ${Math.max(1, inset.border * scale)}px #fff` : undefined,
          }}
        >
        <div
          ref={mapSlot}
          data-testid="map-slot"
          style={{
            width: mapDims.width,
            height: mapDims.height,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
            // The map is non-interactive, so touches belong to the page.
            touchAction: 'pan-y',
          }}
        />
        {(styleLoading || !project) && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              background: 'rgba(9,15,26,0.6)',
              fontSize: 14,
              textAlign: 'center',
              padding: 20,
            }}
          >
            {!project ? 'Add at least two stops to build an animation.' : 'Loading style…'}
          </div>
        )}
        {stopPlacing && !playing && !exporting && mapRef.current && (
          <StopPlacer
            map={mapRef.current}
            scale={scale}
            stops={stops}
            onAdd={(c) => void addStopAt(c)}
            onMove={moveStopTo}
            onDone={() => setStopPlacing(false)}
          />
        )}
        {placing === null && !stopPlacing && !playing && !exporting && project && mapRef.current && annotations.length > 0 && (
          <NoteEditor
            map={mapRef.current}
            scale={scale}
            annotations={annotations}
            visible={(i) => i === selectedAnnotation || (noteFrame?.annotations[`ann-${i}`]?.opacity ?? 0) > 0.02}
            selected={selectedAnnotation}
            onSelect={(i) => {
              setSelectedAnnotation(i);
              if (i !== null) setActivePanel('annotate');
            }}
            onChange={updateNote}
            onDelete={(i) => {
              setAnnotations((prev) => prev.filter((_, j) => j !== i));
              setSelectedAnnotation(null);
            }}
            imageAspect={imageAspect}
          />
        )}
        {placing !== null && (
          <div
            data-testid="placement-overlay"
            onPointerDown={onPlacePointerDown}
            onPointerMove={onPlacePointerMove}
            onPointerUp={onPlacePointerUp}
            onPointerCancel={() => {
              pointerRef.current = null;
            }}
            style={{
              position: 'absolute',
              inset: 0,
              cursor: 'crosshair',
              // Faintest possible tint: enough to signal the mode without
              // changing what the map looks like while you aim.
              background: 'rgba(232,89,12,0.06)',
              zIndex: 3,
              // Touch drags draw instead of scrolling the page.
              touchAction: 'none',
              userSelect: 'none',
            }}
          >
            {draft && annotations[placing] && (
              <DraftShape kind={annotations[placing]!.kind} from={draft.from} to={draft.to} points={draft.points} color={annotations[placing]!.color} />
            )}
            <div
              style={{
                position: 'absolute',
                left: 8,
                top: 8,
                padding: '4px 8px',
                borderRadius: 6,
                background: 'rgba(9,15,26,0.8)',
                fontSize: 12,
                pointerEvents: 'none',
              }}
            >
              {annotations[placing]?.kind === 'path'
                ? 'Draw with the mouse or a finger · end where you started to fill it'
                : (annotationSpec(annotations[placing]?.kind ?? 'text')?.points ?? 1) === 2
                ? annotations[placing]?.coordinates.length === 1
                  ? 'Click where it ends'
                  : 'Drag to draw, or click the start and then the end'
                : 'Click where it goes'}
              {' · Esc to cancel'}
            </div>
          </div>
        )}
        </div>
        {mapRef.current && booted && (
          <MapControls
            map={mapRef.current}
            enabled={ready && !!project && !playing && !exporting && !stopPlacing && placing === null && !styleLoading}
            stops={stops}
            onUseView={(i, view) => setStopView(i, view)}
            onReset={() => seek(playheadRef.current)}
          />
        )}
        <canvas
          ref={overlayRef}
          data-testid="title-overlay"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: dims.width * scale,
            height: dims.height * scale,
            pointerEvents: 'none',
            zIndex: 4,
          }}
        />
        {contextLost && (
          <div
            data-testid="context-lost"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              background: 'rgba(9,15,26,0.85)',
              fontSize: 13,
              textAlign: 'center',
              padding: 20,
            }}
          >
            The browser dropped the map&apos;s graphics context — usually low
            memory. It should come back on its own; reload if it doesn&apos;t.
          </div>
        )}
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: narrow ? 8 : 12,
          alignItems: 'center',
          marginTop: 12,
          width: narrow ? '100%' : dims.width * scale,
          maxWidth: '100%',
        }}
      >
        <button data-testid="undo" onClick={() => step(-1)} disabled={!canUndo || exporting} title="Undo (Ctrl or ⌘ + Z)" aria-label="Undo" style={{ ...btn, padding: '6px 10px', opacity: canUndo ? 1 : 0.4 }}>↶</button>
        <button data-testid="redo" onClick={() => step(1)} disabled={!canRedo || exporting} title="Redo (Ctrl or ⌘ + Shift + Z)" aria-label="Redo" style={{ ...btn, padding: '6px 10px', opacity: canRedo ? 1 : 0.4 }}>↷</button>
        <button onClick={togglePlay} disabled={!ready || exporting || !project} style={btn}>
          {playing ? 'Pause' : 'Play'}
        </button>
        <input
          type="range"
          min={0}
          max={dur}
          value={playheadMs}
          disabled={!project}
          onChange={(e) => {
            playingRef.current = false;
            setPlaying(false);
            audioPreviewRef.current?.stop();
            seek(Number(e.target.value));
          }}
          style={{ flex: 1, minWidth: 110 }}
        />
        <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: 13, opacity: 0.7 }}>
          {(playheadMs / 1000).toFixed(1)}s / {(dur / 1000).toFixed(1)}s
        </span>
        <div style={{ display: 'flex', gap: 4 }}>
          {(['video', 'gif'] as const).map((f) => (
            <button
              key={f}
              data-testid={`export-format-${f}`}
              onClick={() => setExportFormat(f)}
              disabled={exporting}
              title={f === 'gif' ? 'Animated GIF — smaller frame rate, no audio' : 'MP4 / WebM video'}
              style={{
                ...btn,
                padding: '8px 10px',
                fontSize: 11,
                background: exportFormat === f ? '#34496b' : '#1c2a42',
                borderColor: exportFormat === f ? '#4a6592' : '#34496b',
              }}
            >
              {f === 'video' ? 'MP4' : 'GIF'}
            </button>
          ))}
        </div>
        <button
          onClick={() => void runExport()}
          data-testid="export-button"
          disabled={!ready || exporting || !project}
          style={{ ...btn, background: '#e8590c', borderColor: '#e8590c' }}
        >
          {exporting
            ? `Exporting ${(progress * 100).toFixed(0)}%`
            : `Export ${exportFormat === 'gif' ? 'GIF' : 'video'}`}
        </button>
        {exporting && (
          <button data-testid="export-cancel" onClick={() => abortRef.current?.abort()} style={{ ...btn }}>
            Cancel
          </button>
        )}
        {exporting && eta && (
          <span data-testid="export-eta" style={{ fontSize: 11, opacity: 0.7 }}>
            Frame {eta.frame} of {eta.total} · about {eta.seconds >= 60 ? `${Math.floor(eta.seconds / 60)} min ${eta.seconds % 60} s` : `${eta.seconds} s`} left
          </span>
        )}
        {exportNote && !exporting && (
          <span data-testid="export-note" style={{ fontSize: 11, opacity: 0.75 }}>{exportNote}</span>
        )}
        {result && downloadUrl && !exporting && (
          <a
            href={downloadUrl}
            download={downloadName(result.ext)}
            data-testid="download-button"
            style={{ ...btn, background: '#2f9e44', borderColor: '#2f9e44', color: '#fff', textDecoration: 'none' }}
          >
            ⬇ Download {result.ext.toUpperCase()} · {(result.blob.size / 1e6).toFixed(1)} MB
          </a>
        )}
        {result && canShareFile(result) && !exporting && (
          <button
            data-testid="share-button"
            onClick={() => void shareExport(result)}
            style={{ ...btn }}
            title="Send it to another app, such as Photos or CapCut"
          >
            Share…
          </button>
        )}
      </div>

      {mode === 'studio' && project && (
        <Timeline
          project={project}
          stops={stops}
          playheadMs={playheadMs}
          legDurations={legDurations}
          stopDwells={stopDwells}
          selected={selected}
          onSelect={setSelected}
          onSeek={seek}
          onSetLegDuration={(i, ms) =>
            setLegDurations((prev) => {
              const next = [...prev];
              while (next.length < stops.length - 1) next.push(null);
              next[i] = ms;
              return next;
            })
          }
          onSetStopDwell={(i, ms) =>
            setStopDwells((prev) => {
              const next = [...prev];
              while (next.length < stops.length) next.push(null);
              next[i] = ms;
              return next;
            })
          }
          onReset={() => {
            setLegDurations([]);
            setStopDwells([]);
            setSelected(null);
          }}
        />
      )}

      {error && <p style={{ color: '#ff8787', fontSize: 13 }}>{error}</p>}
      {mapErrors.length > 0 && (
        <div style={{ color: '#ffa8a8', fontSize: 12, marginTop: 4 }}>
          Map errors:
          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
            {mapErrors.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      {result && downloadUrl && (
        <p style={{ fontSize: 13, opacity: 0.85 }}>
          {result.frames} frames · {result.codec}
          {result.audio === 'included' && ' + audio'} · {(result.blob.size / 1e6).toFixed(1)} MB ·{' '}
          {(result.wallMs / 1000).toFixed(1)}s ({result.realtimeFactor.toFixed(2)}× realtime) ·{' '}
          <a href={downloadUrl} download={downloadName(result.ext)} style={{ color: '#74c0fc' }}>
            download .{result.ext}
          </a>
          {result.audio !== 'included' && result.audio !== 'none' && (
            <span data-testid="audio-outcome" style={{ color: '#ffc078', display: 'block', fontSize: 12, marginTop: 2 }}>
              {result.audio === 'unsupported-format'
                ? 'GIF has no audio track — export as MP4 to keep the music.'
                : result.audio === 'unsupported-encoder'
                  ? 'This browser has no audio encoder, so the video is silent. Chrome or Edge will include it.'
                  : 'The soundtrack could not be encoded, so the video is silent.'}
            </span>
          )}
          {result.incompleteFrames > 0 && (
            <span
              data-testid="incomplete-frames"
              style={{ color: '#ffc078', display: 'block', fontSize: 12, marginTop: 2 }}
            >
              {result.incompleteFrames} of {result.frames} frames were captured before the
              map finished loading and may show gaps. A faster connection, or a simpler map
              style, will fix it.
            </span>
          )}
        </p>
      )}
    </div>
  );

  return (
    <EditorShell
      panels={panels}
      header={header}
      stage={stage}
      narrow={narrow}
      activeId={activePanel}
      onActivate={setActivePanel}
      aside={
        <DirectorDock
          proposals={proposals}
          reviewChanges={reviewChanges}
          onReviewChange={toggleReview}
          onApply={applyProposal}
          onApplyAll={applyAllProposals}
          onDiscard={discardProposal}
        />
      }
      asideOpen={directorOpen}
      asideDocked={directorDocked}
      onAsideClose={() => setDirectorChoice(false)}
      storyboard={
        <Storyboard
          stops={stops}
          dwells={segments.dwells}
          legs={segments.legs}
          thumbnails={pinOverrides}
          selected={selected}
          playheadMs={playheadMs}
          onSelect={(sel) => {
            setSelected(sel);
            // Selecting a stop should take you to the controls for it, not
            // leave you to work out which tab they live in.
            if (sel) setActivePanel('trip');
          }}
          onSeek={seek}
        />
      }
    />
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: 11, opacity: 0.55, marginBottom: 6, letterSpacing: 0.3 }}>
      {children}
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  background: '#111c2e',
  color: '#e6edf5',
  border: '1px solid #34496b',
  borderRadius: 6,
  padding: '7px 10px',
  fontSize: 13,
  boxSizing: 'border-box',
};

const btn: React.CSSProperties = {
  background: '#1c2a42',
  color: '#e6edf5',
  border: '1px solid #34496b',
  borderRadius: 6,
  padding: '8px 16px',
  fontSize: 14,
  cursor: 'pointer',
};

/** The outline of a shape while it is drawn, in screen pixels over the preview. */
function DraftShape({
  kind,
  from,
  to,
  points,
  color,
}: {
  kind: AnnotationKind;
  from: [number, number];
  to: [number, number];
  points?: [number, number][];
  color: string;
}) {
  const [x1, y1] = from;
  const [x2, y2] = to;
  const stroke = { stroke: color, strokeWidth: 3, fill: 'none', strokeDasharray: '6 4' } as const;
  let shape: React.ReactNode = null;
  if (kind === 'rect') {
    shape = <rect x={Math.min(x1, x2)} y={Math.min(y1, y2)} width={Math.abs(x2 - x1)} height={Math.abs(y2 - y1)} {...stroke} />;
  } else if (kind === 'circle') {
    shape = <circle cx={x1} cy={y1} r={Math.hypot(x2 - x1, y2 - y1)} {...stroke} />;
  } else if (kind === 'path' && points) {
    shape = <polyline points={points.map((q) => q.join(',')).join(' ')} {...stroke} strokeDasharray="none" strokeLinejoin="round" strokeLinecap="round" />;
  } else if (kind === 'line' || kind === 'arrow') {
    const a = Math.atan2(y2 - y1, x2 - x1);
    shape = (
      <>
        <line x1={x1} y1={y1} x2={x2} y2={y2} {...stroke} />
        {kind === 'arrow' && (
          <polyline
            points={`${x2 - 14 * Math.cos(a - 0.5)},${y2 - 14 * Math.sin(a - 0.5)} ${x2},${y2} ${x2 - 14 * Math.cos(a + 0.5)},${y2 - 14 * Math.sin(a + 0.5)}`}
            {...stroke}
            strokeDasharray="none"
          />
        )}
      </>
    );
  }
  return (
    <svg data-testid="draft-shape" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
      <circle cx={x1} cy={y1} r={4} fill={color} />
      {shape}
    </svg>
  );
}

/** Douglas–Peucker on screen points: the indices worth keeping. */
function simplifyIndices(pts: readonly [number, number][], tol: number): number[] {
  if (pts.length <= 2) return pts.map((_, i) => i);
  const keep = new Array<boolean>(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack: Array<[number, number]> = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = pts[a]!;
    const [bx, by] = pts[b]!;
    const dx = bx - ax;
    const dy = by - ay;
    const L = Math.hypot(dx, dy);
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i]!;
      // A loop starts and ends at the same spot, so measure from that spot.
      const d = L < 1e-6 ? Math.hypot(px - ax, py - ay) : Math.abs(dy * px - dx * py + bx * ay - by * ax) / L;
      if (d > worst) [worst, at] = [d, i];
    }
    if (worst > tol && at > 0) {
      keep[at] = true;
      stack.push([a, at], [at, b]);
    }
  }
  return keep.flatMap((k, i) => (k ? [i] : []));
}

/** File name for an export, such as mapmotion-2026-12-24.gif. */
function downloadName(ext: string): string {
  return `mapmotion-${new Date().toISOString().slice(0, 10)}.${ext}`;
}

/** Start a download of an object URL through a temporary link. */
function saveBlobUrl(url: string, name: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

const SHARE_TYPES: Record<string, string> = { gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm' };

function exportFile(result: { blob: Blob; ext: string }): File {
  return new File([result.blob], downloadName(result.ext), { type: SHARE_TYPES[result.ext] ?? result.blob.type });
}

/** Whether this browser can hand the file to another app (iPhone, Android, Safari). */
function canShareFile(result: { blob: Blob; ext: string }): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files: [exportFile(result)] });
  } catch {
    return false;
  }
}

async function shareExport(result: { blob: Blob; ext: string }) {
  try {
    await navigator.share({ files: [exportFile(result)], title: 'MapMotion video' });
  } catch {
    // Cancelled, or the browser refused; the Download button still works.
  }
}
