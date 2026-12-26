'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Map as MLMap } from 'maplibre-gl';
import { boxCentre, fromMercator, rectRing, rotateAbout, toMercator, type LngLat } from '@mapmotion/engine';
import type { AnnotationSetting } from './AnnotatePanel';

/**
 * Select, move, resize and turn the notes on the map.
 *
 * Works in the preview's own pixels: every note is projected to the screen,
 * the selection box and handles are drawn there, and a drag is turned back
 * into map coordinates through the Web Mercator plane (which is what the map
 * is drawn in, so a stretch on screen is the same stretch on the map at any
 * zoom). Pointer events with capture make mouse, trackpad, pen and touch all
 * behave the same.
 *
 * Boxes keep their corners plus a turn; text and images keep an anchor, a
 * size and a turn; lines, arrows and drawn paths keep their points, so a
 * turn or a stretch moves the points themselves.
 */

type Pt = { x: number; y: number };
type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate' | 'p0' | 'p1' | 'body';

/** A note as it sits on screen: centre, size, turn, and the local axes. */
interface Frame {
  c: Pt;
  w: number;
  h: number;
  /** Radians, clockwise on screen. */
  angle: number;
  kind: 'box' | 'circle' | 'segment' | 'path';
  /** For segments and paths: the screen points. */
  pts?: Pt[];
}

const HANDLES: Array<{ id: Handle; hx: number; hy: number }> = [
  { id: 'nw', hx: -1, hy: -1 },
  { id: 'n', hx: 0, hy: -1 },
  { id: 'ne', hx: 1, hy: -1 },
  { id: 'e', hx: 1, hy: 0 },
  { id: 'se', hx: 1, hy: 1 },
  { id: 's', hx: 0, hy: 1 },
  { id: 'sw', hx: -1, hy: 1 },
  { id: 'w', hx: -1, hy: 0 },
];

const ROTATE_CURSOR =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'><path d='M12 4a8 8 0 1 1-7.4 5' fill='none' stroke='white' stroke-width='4' stroke-linecap='round'/><path d='M12 4a8 8 0 1 1-7.4 5' fill='none' stroke='black' stroke-width='2' stroke-linecap='round'/><path d='M2 6l3 4 4-3' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/></svg>\") 12 12, grab";

const RESIZE_CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];

/** The resize cursor whose arrows point along this direction on screen. */
function resizeCursor(dx: number, dy: number, angle: number): string {
  const a = Math.atan2(dy, dx) + angle;
  const deg = ((a * 180) / Math.PI + 360) % 180;
  return RESIZE_CURSORS[Math.round(deg / 45) % 4]!;
}

const rot = (p: Pt, a: number): Pt => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) });
const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const len = (p: Pt) => Math.hypot(p.x, p.y);

let measureCtx: CanvasRenderingContext2D | null = null;
function textWidth(text: string, px: number): number {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * px * 0.55;
  measureCtx.font = `${px}px "Noto Sans", system-ui, sans-serif`;
  return measureCtx.measureText(text || ' ').width;
}

export function NoteEditor({
  map,
  scale,
  annotations,
  visible,
  selected,
  onSelect,
  onChange,
  onDelete,
  imageAspect,
}: {
  map: MLMap;
  /** Display pixels per map pixel (the preview is the map scaled down). */
  scale: number;
  annotations: AnnotationSetting[];
  /** Whether note i is on screen at the current moment of the video. */
  visible: (i: number) => boolean;
  selected: number | null;
  onSelect: (i: number | null) => void;
  onChange: (i: number, patch: Partial<AnnotationSetting>) => void;
  onDelete: (i: number) => void;
  /** Height over width of an image note's picture, once known. */
  imageAspect: (url: string) => number;
}) {
  const [, setTick] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    handle: Handle;
    index: number;
    start: Pt;
    note: AnnotationSetting;
    frame: Frame;
    pointerId: number;
  } | null>(null);
  const [hoverCursor, setHoverCursor] = useState('default');
  const [dragging, setDragging] = useState<Handle | null>(null);
  /** The mouse is over a note, so this layer takes the next press. */
  const [armed, setArmed] = useState(false);

  // Follow the map: the camera moves while the playhead is scrubbed.
  useEffect(() => {
    let raf = 0;
    const bump = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        setTick((t) => t + 1);
      });
    };
    map.on('render', bump);
    map.on('resize', bump);
    return () => {
      map.off('render', bump);
      map.off('resize', bump);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [map]);

  const project = useCallback(
    (ll: LngLat): Pt => {
      const p = map.project(ll as [number, number]);
      return { x: p.x * scale, y: p.y * scale };
    },
    [map, scale],
  );
  const unproject = useCallback(
    (p: Pt): LngLat => {
      const ll = map.unproject([p.x / scale, p.y / scale]);
      return [ll.lng, ll.lat];
    },
    [map, scale],
  );
  /** Mercator units per display pixel at the current zoom. */
  const mercPerPx = () => 1 / (512 * 2 ** map.getZoom() * scale);

  const frameOf = (a: AnnotationSetting): Frame | null => {
    const cs = a.coordinates;
    if (!cs.length) return null;
    if (a.kind === 'rect' && cs.length >= 2) {
      const ring = rectRing(cs[0]!, cs[1]!, a.rotation ?? 0).slice(0, 4).map(project);
      // rectRing goes south-west, south-east, north-east, north-west.
      const [sw, se, , nw] = ring as [Pt, Pt, Pt, Pt];
      const w = len(sub(se, sw));
      const h = len(sub(nw, sw));
      const angle = Math.atan2(se.y - sw.y, se.x - sw.x);
      return { kind: 'box', c: project(boxCentre(cs[0]!, cs[1]!)), w, h, angle };
    }
    if (a.kind === 'circle' && cs.length >= 2) {
      const c = project(cs[0]!);
      const r = len(sub(project(cs[1]!), c));
      return { kind: 'circle', c, w: r * 2, h: r * 2, angle: 0 };
    }
    if ((a.kind === 'line' || a.kind === 'arrow') && cs.length >= 2) {
      const p0 = project(cs[0]!);
      const p1 = project(cs[1]!);
      const c = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
      return { kind: 'segment', c, w: len(sub(p1, p0)), h: 0, angle: Math.atan2(p1.y - p0.y, p1.x - p0.x), pts: [p0, p1] };
    }
    if (a.kind === 'path' && cs.length >= 2) {
      const pts = cs.map(project);
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      return { kind: 'path', c: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0), angle: 0, pts };
    }
    if (a.kind === 'text') {
      const px = a.fontSize * scale;
      return { kind: 'box', c: project(cs[0]!), w: textWidth(a.text || 'Label', px) + 6, h: px * 1.25, angle: ((a.rotation ?? 0) * Math.PI) / 180 };
    }
    if (a.kind === 'image') {
      const w = a.sizePx * scale;
      return { kind: 'box', c: project(cs[0]!), w, h: w * imageAspect(a.imageUrl), angle: ((a.rotation ?? 0) * Math.PI) / 180 };
    }
    return null;
  };

  const frames = annotations.map((a) => frameOf(a));

  const hit = (p: Pt, i: number): boolean => {
    const f = frames[i];
    const a = annotations[i];
    if (!f || !a) return false;
    const slop = 8;
    if (f.kind === 'segment' || (f.kind === 'path' && !a.closed)) {
      const pts = f.pts!;
      const tol = Math.max(slop, (a.widthPx * scale) / 2 + 5);
      for (let k = 1; k < pts.length; k++) if (distToSegment(p, pts[k - 1]!, pts[k]!) <= tol) return true;
      return false;
    }
    if (f.kind === 'path') return pointInPolygon(p, f.pts!) || f.pts!.some((q, k) => k > 0 && distToSegment(p, f.pts![k - 1]!, q) <= slop);
    if (f.kind === 'circle') return len(sub(p, f.c)) <= f.w / 2 + slop;
    const l = rot(sub(p, f.c), -f.angle);
    return Math.abs(l.x) <= f.w / 2 + slop && Math.abs(l.y) <= f.h / 2 + slop;
  };

  const pick = (p: Pt): number | null => {
    if (selected !== null && visible(selected) && hit(p, selected)) return selected;
    for (let i = annotations.length - 1; i >= 0; i--) if (visible(i) && hit(p, i)) return i;
    return null;
  };

  const local = (e: { clientX: number; clientY: number }): Pt => {
    const r = rootRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  /** Move every point of a note by a screen offset, in the Mercator plane. */
  const translated = (a: AnnotationSetting, d: Pt): LngLat[] => {
    const k = mercPerPx();
    return a.coordinates.map((ll) => {
      const [x, y] = toMercator(ll);
      return fromMercator([x + d.x * k, y + d.y * k]);
    });
  };

  const applyDrag = (p: Pt, shift: boolean) => {
    const d = drag.current;
    if (!d) return;
    const { note: a, frame: f, handle, start, index } = d;
    const delta = sub(p, start);

    if (handle === 'body') {
      onChange(index, { coordinates: translated(a, delta) });
      return;
    }

    if (handle === 'rotate') {
      const a0 = Math.atan2(start.y - f.c.y, start.x - f.c.x);
      const a1 = Math.atan2(p.y - f.c.y, p.x - f.c.x);
      let deg = ((a1 - a0) * 180) / Math.PI;
      if (a.kind === 'rect' || a.kind === 'text' || a.kind === 'image') {
        let next = (a.rotation ?? 0) + deg;
        if (shift) next = Math.round(next / 15) * 15;
        next = ((next % 360) + 540) % 360 - 180;
        onChange(index, { rotation: Math.round(next * 10) / 10 });
      } else {
        if (shift && f.kind === 'segment') {
          const target = Math.round(((f.angle * 180) / Math.PI + deg) / 15) * 15;
          deg = target - (f.angle * 180) / Math.PI;
        }
        const centre = unproject(f.c);
        onChange(index, { coordinates: a.coordinates.map((ll) => rotateAbout(ll, centre, deg)) });
      }
      return;
    }

    if (handle === 'p0' || handle === 'p1') {
      const k = handle === 'p0' ? 0 : 1;
      let target = p;
      if (shift) {
        // Hold Shift to keep the line at a multiple of 15°.
        const other = f.pts![1 - k]!;
        const v = sub(p, other);
        const ang = Math.round(Math.atan2(v.y, v.x) / (Math.PI / 12)) * (Math.PI / 12);
        target = add(other, { x: Math.cos(ang) * len(v), y: Math.sin(ang) * len(v) });
      }
      const coords = [...a.coordinates];
      coords[k] = unproject(target);
      onChange(index, { coordinates: coords });
      return;
    }

    const h = HANDLES.find((x) => x.id === handle)!;

    if (f.kind === 'circle') {
      const r = Math.max(4, Math.max(Math.abs(p.x - f.c.x) * (h.hx ? 1 : 0), Math.abs(p.y - f.c.y) * (h.hy ? 1 : 0), h.hx && h.hy ? len(sub(p, f.c)) / Math.SQRT2 : 0));
      onChange(index, { coordinates: [a.coordinates[0]!, unproject({ x: f.c.x + r, y: f.c.y })] });
      return;
    }

    // Box-like: resize in the note's own turned frame, keeping the opposite
    // side (or corner) where it was.
    const L = rot(sub(p, f.c), -f.angle);
    const fx = -h.hx * (f.w / 2);
    const fy = -h.hy * (f.h / 2);
    let x0 = -f.w / 2, x1 = f.w / 2, y0 = -f.h / 2, y1 = f.h / 2;
    if (h.hx) [x0, x1] = [Math.min(fx, L.x), Math.max(fx, L.x)];
    if (h.hy) [y0, y1] = [Math.min(fy, L.y), Math.max(fy, L.y)];
    let w = Math.max(6, x1 - x0);
    let ht = Math.max(6, y1 - y0);
    const keepAspect = (a.kind === 'text' || a.kind === 'image') || (shift && h.hx && h.hy);
    if (keepAspect && f.w > 0 && f.h > 0) {
      const s = h.hx && h.hy ? Math.max(w / f.w, ht / f.h) : h.hx ? w / f.w : ht / f.h;
      w = f.w * s;
      ht = f.h * s;
      if (h.hx) [x0, x1] = h.hx > 0 ? [fx, fx + w] : [fx - w, fx];
      else [x0, x1] = [-w / 2, w / 2];
      if (h.hy) [y0, y1] = h.hy > 0 ? [fy, fy + ht] : [fy - ht, fy];
      else [y0, y1] = [-ht / 2, ht / 2];
    }
    const cNew = add(f.c, rot({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, f.angle));

    if (a.kind === 'rect') {
      const k = mercPerPx();
      const [mx, my] = toMercator(unproject(cNew));
      const hw = (w / 2) * k;
      const hh = (ht / 2) * k;
      onChange(index, { coordinates: [fromMercator([mx - hw, my + hh]), fromMercator([mx + hw, my - hh])] });
      return;
    }
    if (a.kind === 'text') {
      const s = w / f.w;
      onChange(index, { coordinates: [unproject(cNew)], fontSize: Math.max(6, Math.min(200, Math.round(a.fontSize * s * 2) / 2)) });
      return;
    }
    if (a.kind === 'image') {
      const s = w / f.w;
      onChange(index, { coordinates: [unproject(cNew)], sizePx: Math.max(8, Math.min(1200, Math.round(a.sizePx * s))) });
      return;
    }
    if (f.kind === 'path') {
      // Stretch every point from the fixed side of the box.
      const sx = (x1 - x0) / f.w;
      const sy = (y1 - y0) / f.h;
      const ox = f.c.x + (h.hx ? fx : x0);
      const oy = f.c.y + (h.hy ? fy : y0);
      const ox0 = f.c.x + (h.hx ? fx : -f.w / 2);
      const oy0 = f.c.y + (h.hy ? fy : -f.h / 2);
      onChange(index, {
        coordinates: f.pts!.map((q) => unproject({ x: ox + (q.x - ox0) * sx, y: oy + (q.y - oy0) * sy })),
      });
    }
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const p = local(e);
    const handle = (e.target as HTMLElement).closest('[data-handle]')?.getAttribute('data-handle') as Handle | null;
    let index = selected;
    let h: Handle | null = handle;
    if (!h || index === null) {
      index = pick(p);
      h = index === null ? null : 'body';
    }
    if (index === null || !h) {
      onSelect(null);
      return;
    }
    const frame = frames[index];
    if (!frame) return;
    e.preventDefault();
    if (index !== selected) onSelect(index);
    rootRef.current?.setPointerCapture(e.pointerId);
    rootRef.current?.focus({ preventScroll: true });
    drag.current = { handle: h, index, start: p, note: structuredClone(annotations[index]!), frame, pointerId: e.pointerId };
    setDragging(h);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = local(e);
    if (drag.current && drag.current.pointerId === e.pointerId) {
      applyDrag(p, e.shiftKey);
      return;
    }
    if (e.pointerType === 'mouse') {
      const i = pick(p);
      setHoverCursor(i === null ? 'default' : 'move');
    }
  };

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId !== e.pointerId) return;
    drag.current = null;
    setDragging(null);
  };

  // Keyboard: arrows nudge, Delete removes, Esc lets go.
  useEffect(() => {
    if (selected === null) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const a = annotations[selected];
      if (!a) return;
      const step = e.shiftKey ? 10 : 1;
      const d: Record<string, Pt> = {
        ArrowLeft: { x: -step, y: 0 },
        ArrowRight: { x: step, y: 0 },
        ArrowUp: { x: 0, y: -step },
        ArrowDown: { x: 0, y: step },
      };
      if (d[e.key]) {
        e.preventDefault();
        onChange(selected, { coordinates: translated(a, d[e.key]!) });
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        onDelete(selected);
      } else if (e.key === 'Escape') {
        e.stopPropagation();
        onSelect(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // translated reads the live map zoom, so it needs no dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, annotations, onChange, onDelete, onSelect]);

  // Between notes the map underneath can be moved (components/MapControls),
  // so this layer only takes presses on a note, on a selected note's
  // handles, or while a drag is under way. A capture listener on the parent
  // sees every press first: a mouse is armed on hover, and a finger tap on a
  // note selects it without the map seeing the tap.
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  useEffect(() => {
    const root = rootRef.current;
    const parent = root?.parentElement;
    if (!root || !parent) return;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || drag.current) return;
      setArmed(pickRef.current(local(e)) !== null);
    };
    const down = (e: PointerEvent) => {
      if (drag.current || root.contains(e.target as Node)) return;
      const i = pickRef.current(local(e));
      if (i === null) return;
      e.preventDefault();
      e.stopPropagation();
      selectRef.current(i);
    };
    parent.addEventListener('pointermove', move, true);
    parent.addEventListener('pointerdown', down, true);
    return () => {
      parent.removeEventListener('pointermove', move, true);
      parent.removeEventListener('pointerdown', down, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const live = selected !== null || armed || dragging !== null;

  const sel = selected !== null && visible(selected) ? frames[selected] : null;
  const selNote = selected !== null ? annotations[selected] : undefined;
  const touchish = useMemo(() => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches, []);
  const hs = touchish ? 22 : 12; // hit size

  return (
    <div
      ref={rootRef}
      data-testid="note-editor"
      tabIndex={-1}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerLeave={() => !drag.current && setHoverCursor('default')}
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 2,
        outline: 'none',
        pointerEvents: live ? 'auto' : 'none',
        cursor: dragging === 'body' ? 'move' : dragging === 'rotate' ? ROTATE_CURSOR : hoverCursor,
        // With a note selected, a finger drag edits it; otherwise the page
        // still scrolls when you swipe over the preview.
        touchAction: selected !== null ? 'none' : 'pan-y',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    >
      {sel && selNote && (
        <SelectionChrome frame={sel} note={selNote} hs={hs} dragging={dragging} />
      )}
    </div>
  );
}

function SelectionChrome({ frame: f, note, hs, dragging }: { frame: Frame; note: AnnotationSetting; hs: number; dragging: Handle | null }) {
  const deg = (f.angle * 180) / Math.PI;
  const handleBox = (id: string, x: number, y: number, cursor: string, round = false, title?: string) => (
    <div
      key={id}
      data-handle={id}
      data-testid={`note-handle-${id}`}
      title={title}
      style={{
        position: 'absolute',
        left: x - hs / 2,
        top: y - hs / 2,
        width: hs,
        height: hs,
        cursor,
        display: 'grid',
        placeItems: 'center',
        touchAction: 'none',
      }}
    >
      <span
        style={{
          width: 10,
          height: 10,
          boxSizing: 'border-box',
          background: '#fff',
          border: '1.5px solid #1971c2',
          borderRadius: round ? '50%' : 2,
          boxShadow: '0 0 0 1px rgba(0,0,0,0.25)',
          pointerEvents: 'none',
        }}
      />
    </div>
  );

  if (f.kind === 'segment') {
    const [p0, p1] = f.pts as [Pt, Pt];
    const n = { x: -Math.sin(f.angle), y: Math.cos(f.angle) };
    const rh = add(f.c, { x: -n.x * 30, y: -n.y * 30 });
    return (
      <>
        <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible', pointerEvents: 'none' }}>
          <line x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y} stroke="#1971c2" strokeWidth={1.5} strokeDasharray="4 3" />
          <line x1={f.c.x} y1={f.c.y} x2={rh.x} y2={rh.y} stroke="#1971c2" strokeWidth={1} />
        </svg>
        {handleBox('p0', p0.x, p0.y, 'crosshair', true, 'Drag to move this end')}
        {handleBox('p1', p1.x, p1.y, 'crosshair', true, 'Drag to move this end')}
        {handleBox('rotate', rh.x, rh.y, ROTATE_CURSOR, true, 'Drag to turn · Shift snaps to 15°')}
      </>
    );
  }

  const canRotate = f.kind !== 'circle';
  const top = rot({ x: 0, y: -f.h / 2 - 26 }, f.angle);
  const rh = add(f.c, top);
  const edge = add(f.c, rot({ x: 0, y: -f.h / 2 }, f.angle));
  const sideHandles = note.kind !== 'text' && note.kind !== 'image';
  return (
    <>
      <div
        data-testid="note-selection"
        data-kind={note.kind}
        style={{
          position: 'absolute',
          left: f.c.x - f.w / 2,
          top: f.c.y - f.h / 2,
          width: f.w,
          height: f.h,
          transform: `rotate(${deg}deg)`,
          border: '1.5px solid #1971c2',
          borderRadius: f.kind === 'circle' ? '50%' : 0,
          boxSizing: 'border-box',
          pointerEvents: 'none',
          boxShadow: dragging ? 'none' : '0 0 0 1px rgba(255,255,255,0.5)',
        }}
      />
      {canRotate && (
        <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible', pointerEvents: 'none' }}>
          <line x1={edge.x} y1={edge.y} x2={rh.x} y2={rh.y} stroke="#1971c2" strokeWidth={1} />
        </svg>
      )}
      {HANDLES.filter((h) => sideHandles || (h.hx && h.hy)).map((h) => {
        const p = add(f.c, rot({ x: (h.hx * f.w) / 2, y: (h.hy * f.h) / 2 }, f.angle));
        return handleBox(h.id, p.x, p.y, resizeCursor(h.hx, h.hy, f.angle), false, h.hx && h.hy ? 'Drag to resize · Shift keeps the shape' : 'Drag to resize');
      })}
      {canRotate && handleBox('rotate', rh.x, rh.y, ROTATE_CURSOR, true, 'Drag to turn · Shift snaps to 15°')}
    </>
  );
}

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / Math.max(1e-9, ab.x * ab.x + ab.y * ab.y)));
  return len(sub(p, add(a, { x: ab.x * t, y: ab.y * t })));
}

function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
