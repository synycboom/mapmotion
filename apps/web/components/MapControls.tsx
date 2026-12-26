'use client';

import { useEffect, useState } from 'react';
import type maplibregl from 'maplibre-gl';

/**
 * Explore the map between plays.
 *
 * The preview map is the video's camera, so it is built non-interactive.
 * While nothing is playing or exporting, this switches MapLibre's own
 * gestures on (drag, scroll or pinch to zoom, right-drag or a two-finger
 * twist to rotate, Ctrl-drag or a three-finger slide on a phone to tilt) and
 * adds buttons
 * for the same moves. Moving the map changes nothing in the video until
 * "Use this view" saves the zoom, tilt and rotation on a stop; playing or
 * scrubbing puts the video's camera back.
 */
export function MapControls({
  map,
  enabled,
  stops,
  onUseView,
  onReset,
}: {
  map: maplibregl.Map;
  enabled: boolean;
  /** "Use this view" saves on the stop nearest the middle of the map. */
  stops: ReadonlyArray<{ name: string; coordinate: [number, number] }>;
  onUseView: (index: number, view: { zoom: number; bearing: number; pitch: number }) => void;
  onReset: () => void;
}) {
  const [moved, setMoved] = useState(false);
  const [view, setView] = useState({ bearing: map.getBearing(), pitch: map.getPitch() });
  const [coarse, setCoarse] = useState(false);
  const [hintSeen, setHintSeen] = useState(true);

  useEffect(() => {
    setCoarse(window.matchMedia?.('(pointer: coarse)').matches ?? false);
    try {
      setHintSeen(localStorage.getItem('mm-map-hint') === '1');
    } catch {
      setHintSeen(false);
    }
  }, []);

  // Turn MapLibre's gestures on only while the map is free to explore.
  useEffect(() => {
    const handlers = [map.dragPan, map.scrollZoom, map.dragRotate, map.doubleClickZoom, map.touchZoomRotate, map.touchPitch, map.keyboard];
    const canvas = map.getCanvasContainer();
    if (enabled) {
      for (const h of handlers) h.enable();
      // One finger keeps scrolling the page on a phone; two move the map.
      if (coarse) map.cooperativeGestures.enable();
      else map.cooperativeGestures.disable();
      canvas.classList.add('mm-explore');
    } else {
      for (const h of handlers) h.disable();
      map.cooperativeGestures.disable();
      canvas.classList.remove('mm-explore');
    }
  }, [map, enabled, coarse]);

  // Track moves: a gesture (with an original event) marks the view as changed.
  useEffect(() => {
    const onMove = () => setView({ bearing: map.getBearing(), pitch: map.getPitch() });
    const onStart = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) markMoved();
    };
    map.on('move', onMove);
    map.on('movestart', onStart);
    return () => {
      map.off('move', onMove);
      map.off('movestart', onStart);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  // Playing or exporting puts the video's camera back.
  useEffect(() => {
    if (!enabled) setMoved(false);
  }, [enabled]);

  const markMoved = () => {
    setMoved(true);
    if (!hintSeen) {
      setHintSeen(true);
      try {
        localStorage.setItem('mm-map-hint', '1');
      } catch {
        /* private mode */
      }
    }
  };

  const ease = (opts: maplibregl.EaseToOptions) => {
    markMoved();
    map.easeTo({ duration: 300, ...opts });
  };

  if (!enabled) return null;

  // The stop nearest the middle of the view, in screen pixels.
  let target = -1;
  {
    const c = map.getCanvas();
    const cx = c.clientWidth / 2, cy = c.clientHeight / 2;
    let best = Infinity;
    stops.forEach((s, i) => {
      const p = map.project(s.coordinate);
      const d = Math.hypot(p.x - cx, p.y - cy);
      if (d < best) { best = d; target = i; }
    });
  }
  const stopName = target >= 0 ? stops[target]!.name : null;
  const bearing = Math.round(view.bearing);
  const pitch = Math.round(view.pitch);
  const b: React.CSSProperties = {
    width: 30,
    height: 30,
    display: 'grid',
    placeItems: 'center',
    background: 'rgba(16,24,40,0.88)',
    color: '#e6edf5',
    border: '1px solid #34496b',
    borderRadius: 8,
    fontSize: 16,
    lineHeight: 1,
    cursor: 'pointer',
    padding: 0,
    touchAction: 'manipulation',
  };
  const group: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4 };

  return (
    <>
      <div
        data-testid="map-controls"
        style={{
          position: 'absolute',
          top: 8,
          right: 8,
          zIndex: 6,
          display: 'grid',
          gridTemplateColumns: 'repeat(2, auto)',
          gap: 4,
          justifyItems: 'center',
        }}
      >
        <button data-testid="map-zoom-in" aria-label="Zoom in" title="Zoom in" style={b} onClick={() => ease({ zoom: map.getZoom() + 1 })}>
          +
        </button>
        <button data-testid="map-zoom-out" aria-label="Zoom out" title="Zoom out" style={b} onClick={() => ease({ zoom: map.getZoom() - 1 })}>
          −
        </button>
        <button data-testid="map-rotate-left" aria-label="Rotate left" title="Rotate left" style={b} onClick={() => ease({ bearing: map.getBearing() - 20 })}>
          ⟲
        </button>
        <button data-testid="map-rotate-right" aria-label="Rotate right" title="Rotate right" style={b} onClick={() => ease({ bearing: map.getBearing() + 20 })}>
          ⟳
        </button>
        <button data-testid="map-tilt-up" aria-label="Tilt more" title="Tilt more" style={b} onClick={() => ease({ pitch: Math.min(85, map.getPitch() + 15) })}>
          <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden>
            <path d="M4 2 H14 L17 12 H1 Z" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <path d="M9 0 L12 3 H6 Z" fill="currentColor" />
          </svg>
        </button>
        <button data-testid="map-tilt-down" aria-label="Tilt less" title="Tilt less" style={b} onClick={() => ease({ pitch: Math.max(0, map.getPitch() - 15) })}>
          <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden>
            <rect x="2" y="3" width="14" height="10" fill="none" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </button>
        <button
          data-testid="map-north"
          aria-label={`Rotated ${bearing} degrees. Turn north up`}
          title="Turn north up"
          style={b}
          onClick={() => ease({ bearing: 0 })}
        >
          <span style={{ display: 'inline-block', transform: `rotate(${-bearing}deg)`, lineHeight: 0 }}>
            <svg width="14" height="18" viewBox="0 0 16 20" aria-hidden>
              <path d="M8 0 L14 10 L8 8 L2 10 Z" fill="#ff6b6b" />
              <path d="M8 20 L14 10 L8 12 L2 10 Z" fill="#c4d0e0" />
            </svg>
          </span>
        </button>
        <span
          data-testid="map-view-readout"
          title="Tilt · rotation"
          style={{ alignSelf: 'center', fontSize: 9, lineHeight: 1.2, textAlign: 'center', color: '#c4d0e0', background: 'rgba(16,24,40,0.75)', borderRadius: 4, padding: '2px 3px' }}
        >
          {pitch}°
          <br />
          {((bearing % 360) + 360) % 360}°
        </span>
      </div>

      {moved && (
        <div
          data-testid="map-view-bar"
          style={{
            position: 'absolute',
            left: 8,
            bottom: 8,
            right: 80,
            zIndex: 6,
            display: 'flex',
            flexWrap: 'wrap',
            gap: 6,
          }}
        >
          {stopName && (
            <button
              data-testid="map-use-view"
              onClick={() => {
                onUseView(target, { zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() });
                setMoved(false);
              }}
              style={{ ...b, width: 'auto', height: 32, padding: '0 10px', fontSize: 12, background: '#e8590c', borderColor: '#e8590c' }}
              title="Saves this zoom, tilt and rotation on the stop. The camera still centres on the stop."
            >
              Use this view for {stopName}
            </button>
          )}
          <button
            data-testid="map-reset-view"
            onClick={() => {
              setMoved(false);
              onReset();
            }}
            style={{ ...b, width: 'auto', height: 32, padding: '0 10px', fontSize: 12 }}
          >
            Back to the video&apos;s view
          </button>
        </div>
      )}

      {!moved && !hintSeen && (
        <div
          data-testid="map-hint"
          style={{
            position: 'absolute',
            left: 8,
            bottom: 8,
            zIndex: 6,
            fontSize: 11,
            padding: '4px 8px',
            borderRadius: 6,
            background: 'rgba(9,15,26,0.8)',
            pointerEvents: 'none',
            maxWidth: 'calc(100% - 88px)',
          }}
        >
          {coarse
            ? 'Two fingers move the map, pinch to zoom and twist to rotate. Slide three fingers up or down to tilt'
            : 'Drag to move, scroll to zoom, right-drag to rotate and tilt'}
        </div>
      )}
    </>
  );
}
