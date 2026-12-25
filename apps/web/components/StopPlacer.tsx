'use client';

import { useEffect, useRef, useState } from 'react';
import type { Map as MLMap } from 'maplibre-gl';
import type { LngLat, TripStop } from '@mapmotion/engine';

/**
 * "Place on map" mode, over the preview: click an empty spot to add a stop
 * there, drag a stop's handle to move it. The map itself stays
 * non-interactive (its camera is the video's), so this is a thin layer on
 * top that converts screen points with project/unproject.
 *
 * The preview is CSS-scaled, so map pixels are multiplied by `scale` on the
 * way out and divided by it on the way in.
 */
export function StopPlacer({
  map,
  scale,
  stops,
  onAdd,
  onMove,
  onDone,
}: {
  map: MLMap;
  scale: number;
  stops: TripStop[];
  onAdd: (coordinate: LngLat) => void;
  onMove: (index: number, coordinate: LngLat) => void;
  onDone: () => void;
}) {
  const [, setTick] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ index: number | null; id: number; x: number; y: number; moved: boolean } | null>(null);
  const [dragPos, setDragPos] = useState<{ index: number; x: number; y: number } | null>(null);

  // Handles follow the map whenever it redraws (a seek, a style swap, the
  // trip re-framing after an edit).
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    map.on('render', bump);
    return () => {
      map.off('render', bump);
    };
  }, [map]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDone();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDone]);

  const local = (e: React.PointerEvent): [number, number] => {
    const r = boxRef.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const toLngLat = (x: number, y: number): LngLat => {
    const at = map.unproject([x / scale, y / scale]);
    let lng = at.lng;
    while (lng > 180) lng -= 360;
    while (lng < -180) lng += 360;
    return [lng, Math.max(-85, Math.min(85, at.lat))];
  };

  const down = (e: React.PointerEvent, index: number | null) => {
    e.stopPropagation();
    const [x, y] = local(e);
    drag.current = { index, id: e.pointerId, x, y, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const [x, y] = local(e);
    if (Math.hypot(x - d.x, y - d.y) > 4) d.moved = true;
    if (d.index !== null && d.moved) setDragPos({ index: d.index, x, y });
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId) return;
    const [x, y] = local(e);
    setDragPos(null);
    if (d.index !== null) {
      if (d.moved) onMove(d.index, toLngLat(x, y));
    } else if (!d.moved) {
      onAdd(toLngLat(x, y));
    }
  };

  const real = stops.map((s) => (s.via ? null : s));
  let n = 0;
  return (
    <div
      ref={boxRef}
      data-testid="stop-placer"
      onPointerDown={(e) => down(e, null)}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => {
        drag.current = null;
        setDragPos(null);
      }}
      style={{
        position: 'absolute',
        inset: 0,
        cursor: 'crosshair',
        background: 'rgba(32,201,151,0.05)',
        zIndex: 4,
        touchAction: 'none',
        userSelect: 'none',
      }}
    >
      {stops.map((s, i) => {
        const p = map.project(s.coordinate);
        const at = dragPos?.index === i ? { x: dragPos.x, y: dragPos.y } : { x: p.x * scale, y: p.y * scale };
        const label = real[i] ? String(++n) : '·';
        return (
          <button
            key={i}
            data-testid={`stop-handle-${i}`}
            aria-label={`Drag ${s.name} to move it`}
            title={`${s.name}: drag to move`}
            onPointerDown={(e) => down(e, i)}
            onPointerMove={move}
            onPointerUp={up}
            style={{
              position: 'absolute',
              left: at.x - 12,
              top: at.y - 12,
              width: 24,
              height: 24,
              borderRadius: '50%',
              border: '2px solid #fff',
              background: s.via ? '#495057' : '#20c997',
              color: '#fff',
              fontSize: 11,
              fontWeight: 700,
              display: 'grid',
              placeItems: 'center',
              cursor: 'grab',
              boxShadow: '0 2px 6px rgba(0,0,0,0.5)',
              padding: 0,
              touchAction: 'none',
            }}
          >
            {label}
          </button>
        );
      })}
      <div
        style={{
          position: 'absolute',
          left: 8,
          top: 8,
          padding: '4px 8px',
          borderRadius: 6,
          background: 'rgba(9,15,26,0.85)',
          fontSize: 11,
          color: '#e6edf5',
          pointerEvents: 'none',
        }}
      >
        Click the map to add a stop · drag a stop to move it · Esc when done
      </div>
      <button
        data-testid="stop-placer-done"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onDone}
        style={{
          position: 'absolute',
          right: 8,
          top: 8,
          padding: '4px 10px',
          borderRadius: 6,
          border: '1px solid #20c997',
          background: '#0b2b24',
          color: '#e6edf5',
          fontSize: 12,
          cursor: 'pointer',
        }}
      >
        Done
      </button>
    </div>
  );
}
