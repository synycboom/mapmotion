'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { formatColor, hsvaToRgba, parseColor, rgbaToHsva, type Hsva } from '../lib/color';

/**
 * One colour picker for every colour in the editor: a swatch button that
 * opens a small panel with a saturation/brightness square, a hue bar, an
 * opacity bar, a hex field and a row of presets.
 *
 * Everything is driven by pointer events with pointer capture, so a mouse,
 * a trackpad, a pen and a finger all drag the same way, and the bars are
 * also sliders for the keyboard (arrow keys, Shift for bigger steps).
 * The value in and out is the editor's stored form: `#rrggbb`, or
 * `#rrggbbaa` when it isn't fully opaque.
 */

export const DEFAULT_SWATCHES = [
  '#e8590c',
  '#ffd43b',
  '#2f9e44',
  '#1971c2',
  '#9c36b5',
  '#e03131',
  '#ffffff',
  '#1a1a2e',
];

const CHECKER: CSSProperties = {
  backgroundColor: '#fff',
  backgroundImage:
    'linear-gradient(45deg,#c8ced8 25%,transparent 25%),linear-gradient(-45deg,#c8ced8 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#c8ced8 75%),linear-gradient(-45deg,transparent 75%,#c8ced8 75%)',
  backgroundSize: '8px 8px',
  backgroundPosition: '0 0,0 4px,4px -4px,-4px 0',
};

const PANEL_W = 232;

function toHsva(value: string): Hsva {
  return rgbaToHsva(parseColor(value) ?? { r: 0, g: 0, b: 0, a: 1 });
}

export function ColorPicker({
  value,
  onChange,
  testId,
  label,
  disabled,
  alpha = true,
  swatches = DEFAULT_SWATCHES,
  showValue = false,
}: {
  value: string;
  onChange: (next: string) => void;
  testId: string;
  /** Accessible name, e.g. "Route colour". */
  label: string;
  disabled?: boolean;
  /** Offer the opacity bar. */
  alpha?: boolean;
  swatches?: readonly string[];
  /** Print the hex and opacity beside the swatch. */
  showValue?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [hsva, setHsva] = useState<Hsva>(() => toHsva(value));
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Follow outside changes (undo, a template, the Director) without losing
  // the hue when the colour is grey and the hue can't be read back.
  useEffect(() => {
    const current = formatColor(hsvaToRgba(hsva));
    if (current.toLowerCase() !== value.toLowerCase()) {
      const next = toHsva(value);
      setHsva((prev) => (next.s === 0 || next.v === 0 ? { ...next, h: prev.h } : next));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const emit = useCallback(
    (next: Hsva) => {
      const n = alpha ? next : { ...next, a: 1 };
      setHsva(n);
      setHexDraft(null);
      onChange(formatColor(hsvaToRgba(n)));
    },
    [alpha, onChange],
  );

  // Place the panel under the swatch, kept inside the window on a phone.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      if (!r) return;
      const h = panelRef.current?.offsetHeight ?? 300;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - PANEL_W - 8));
      const below = r.bottom + 6;
      const top = below + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 6) : below;
      setPos({ left, top });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const rgba = hsvaToRgba(hsva);
  const solid = formatColor({ ...rgba, a: 1 });
  const pct = Math.round(hsva.a * 100);
  const hueColor = formatColor(hsvaToRgba({ h: hsva.h, s: 1, v: 1, a: 1 }));

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <button
        ref={triggerRef}
        type="button"
        data-testid={testId}
        data-value={value}
        aria-label={`${label}: ${value}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={label}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        style={{
          ...CHECKER,
          position: 'relative',
          width: 30,
          height: 24,
          padding: 0,
          border: '1px solid #34496b',
          borderRadius: 5,
          cursor: disabled ? 'default' : 'pointer',
          overflow: 'hidden',
          flexShrink: 0,
          opacity: disabled ? 0.5 : 1,
        }}
      >
        <span style={{ position: 'absolute', inset: 0, background: value }} />
      </button>
      {showValue && (
        <span style={{ fontSize: 10, opacity: 0.6, fontVariantNumeric: 'tabular-nums' }}>
          {solid.toUpperCase()}
          {alpha && pct < 100 ? ` · ${pct}%` : ''}
        </span>
      )}

      {open && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label={label}
          data-testid={`${testId}-popover`}
          style={{
            position: 'fixed',
            left: pos?.left ?? -9999,
            top: pos?.top ?? -9999,
            width: PANEL_W,
            boxSizing: 'border-box',
            padding: 10,
            background: '#0f1828',
            border: '1px solid #34496b',
            borderRadius: 10,
            boxShadow: '0 10px 30px rgba(0,0,0,0.5)',
            zIndex: 1000,
            userSelect: 'none',
          }}
        >
          <Area2D
            testId={`${testId}-sv`}
            x={hsva.s}
            y={1 - hsva.v}
            onChange={(x, y) => emit({ ...hsva, s: x, v: 1 - y })}
            label="Saturation and brightness"
            style={{
              height: 132,
              borderRadius: 6,
              background: `linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,${hueColor})`,
            }}
            thumbColor={solid}
          />

          <Bar
            testId={`${testId}-hue`}
            label="Hue"
            value={hsva.h / 360}
            onChange={(f) => emit({ ...hsva, h: f * 360 })}
            valueText={`${Math.round(hsva.h)}°`}
            background="linear-gradient(to right,#f00 0%,#ff0 17%,#0f0 33%,#0ff 50%,#00f 67%,#f0f 83%,#f00 100%)"
            thumbColor={hueColor}
          />

          {alpha && (
            <Bar
              testId={`${testId}-alpha`}
              label="Opacity"
              value={hsva.a}
              onChange={(f) => emit({ ...hsva, a: Math.round(f * 100) / 100 })}
              valueText={`${pct}%`}
              checker
              background={`linear-gradient(to right,${formatColor({ ...rgba, a: 0 })},${solid})`}
              thumbColor={value}
            />
          )}

          <div style={{ display: 'flex', gap: 6, marginTop: 9, alignItems: 'center' }}>
            <input
              data-testid={`${testId}-hex`}
              aria-label="Hex colour"
              value={hexDraft ?? formatColor(rgba).toUpperCase()}
              spellCheck={false}
              onChange={(e) => {
                setHexDraft(e.target.value);
                const c = parseColor(e.target.value);
                if (c) {
                  const next = rgbaToHsva(alpha ? c : { ...c, a: 1 });
                  setHsva(next);
                  onChange(formatColor(hsvaToRgba(next)));
                }
              }}
              onBlur={() => setHexDraft(null)}
              style={fieldStyle(1)}
            />
            {alpha && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 3, fontSize: 11, opacity: 0.8, flexShrink: 0 }}>
                <input
                  data-testid={`${testId}-opacity`}
                  aria-label="Opacity percent"
                  type="number"
                  min={0}
                  max={100}
                  value={pct}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) emit({ ...hsva, a: Math.min(100, Math.max(0, n)) / 100 });
                  }}
                  style={{ ...fieldStyle(0), flex: 'none', width: 54, padding: '5px 4px 5px 7px' }}
                />
                %
              </label>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 9 }}>
            {swatches.map((c) => (
              <button
                key={c}
                type="button"
                data-testid={`${testId}-swatch-${c.slice(1).toLowerCase()}`}
                aria-label={`Use ${c}`}
                onClick={() => emit({ ...toHsva(c), a: hsva.a })}
                style={{
                  width: 20,
                  height: 20,
                  padding: 0,
                  borderRadius: 4,
                  background: c,
                  border: `2px solid ${solid.toLowerCase() === c.toLowerCase() ? '#e6edf5' : '#1c2a42'}`,
                  cursor: 'pointer',
                }}
              />
            ))}
          </div>
        </div>
      )}
    </span>
  );
}

function fieldStyle(flex: number): CSSProperties {
  return {
    flex,
    minWidth: 0,
    background: '#111c2e',
    color: '#e6edf5',
    border: '1px solid #34496b',
    borderRadius: 5,
    padding: '5px 7px',
    fontSize: 12,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  };
}

/** Drag anywhere in the box; the thumb follows the pointer. */
function useDrag(onMove: (fx: number, fy: number) => void) {
  return (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    el.focus();
    const at = (ev: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect();
      onMove(
        Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)),
        Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)),
      );
    };
    at(e);
    const move = (ev: PointerEvent) => at(ev);
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
}

function Area2D({
  x,
  y,
  onChange,
  style,
  thumbColor,
  testId,
  label,
}: {
  x: number;
  y: number;
  onChange: (x: number, y: number) => void;
  style: CSSProperties;
  thumbColor: string;
  testId: string;
  label: string;
}) {
  const onPointerDown = useDrag(onChange);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.1 : 0.01;
    const d: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const m = d[e.key];
    if (!m) return;
    e.preventDefault();
    onChange(Math.min(1, Math.max(0, x + m[0])), Math.min(1, Math.max(0, y + m[1])));
  };
  return (
    <div
      data-testid={testId}
      role="slider"
      aria-label={label}
      aria-valuetext={`saturation ${Math.round(x * 100)}%, brightness ${Math.round((1 - y) * 100)}%`}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      style={{ position: 'relative', touchAction: 'none', cursor: 'crosshair', outline: 'none', ...style }}
    >
      <span
        style={{
          position: 'absolute',
          left: `${x * 100}%`,
          top: `${y * 100}%`,
          width: 14,
          height: 14,
          marginLeft: -7,
          marginTop: -7,
          borderRadius: '50%',
          border: '2px solid #fff',
          boxShadow: '0 0 0 1px rgba(0,0,0,0.5)',
          background: thumbColor,
          pointerEvents: 'none',
          boxSizing: 'border-box',
        }}
      />
    </div>
  );
}

function Bar({
  value,
  onChange,
  background,
  checker,
  thumbColor,
  testId,
  label,
  valueText,
}: {
  value: number;
  onChange: (f: number) => void;
  background: string;
  checker?: boolean;
  thumbColor: string;
  testId: string;
  label: string;
  valueText: string;
}) {
  const onPointerDown = useDrag((fx) => onChange(fx));
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.1 : 0.01;
    let next: number | null = null;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = value - step;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = value + step;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = 1;
    if (next === null) return;
    e.preventDefault();
    onChange(Math.min(1, Math.max(0, next)));
  };
  return (
    <div
      data-testid={testId}
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      aria-valuetext={valueText}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      style={{
        ...(checker ? CHECKER : {}),
        position: 'relative',
        height: 14,
        marginTop: 10,
        borderRadius: 7,
        touchAction: 'none',
        cursor: 'pointer',
        outline: 'none',
      }}
    >
      <span style={{ position: 'absolute', inset: 0, borderRadius: 7, background }} />
      <span
        style={{
          position: 'absolute',
          left: `${value * 100}%`,
          top: '50%',
          width: 16,
          height: 16,
          marginLeft: -8,
          marginTop: -8,
          borderRadius: '50%',
          border: '2px solid #fff',
          boxShadow: '0 0 0 1px rgba(0,0,0,0.5)',
          background: thumbColor,
          pointerEvents: 'none',
          boxSizing: 'border-box',
        }}
      />
    </div>
  );
}
