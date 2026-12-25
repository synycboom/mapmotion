'use client';

import { useState } from 'react';
import { VEHICLES, type TripStop } from '@mapmotion/engine';
import { ColorPicker } from './ColorPicker';

export interface LegLookChange {
  legVehicle?: string;
  legColor?: string | null;
  legPhoto?: string | null;
}

/** Short stable key for a photo's data URL, so the icon id stays small. */
export function photoKey(url: string): string {
  let h = 2166136261;
  for (let i = 0; i < url.length; i += Math.max(1, Math.floor(url.length / 4096))) {
    h ^= url.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36) + url.length.toString(36);
}

/** Read an image file, shrink it to a vehicle-sized square JPEG data URL. */
async function readPhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 192;
  c.getContext('2d')!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 192, 192);
  bitmap.close();
  return c.toDataURL('image/jpeg', 0.85);
}

/**
 * Per-leg look: which vehicle rides it (any vehicle, an emoji, or your own
 * photo) and the line colour. Folded away behind one small button so the
 * stop list stays short.
 */
export function LegLook({
  index,
  from,
  routeColor,
  onChange,
}: {
  index: number;
  /** The stop the leg leaves from; the look is stored on it. */
  from: TripStop;
  routeColor: string;
  onChange: (leg: number, change: LegLookChange) => void;
}) {
  const [open, setOpen] = useState(false);
  const [emoji, setEmoji] = useState(from.legVehicle?.startsWith('emoji:') ? from.legVehicle.slice(6) : '');
  const v = from.legVehicle ?? 'auto';
  const kind = v.startsWith('emoji:') ? 'emoji' : v.startsWith('photo:') ? 'photo' : v;
  const custom = kind !== 'auto' || !!from.legColor;
  const summary =
    kind === 'emoji' ? v.slice(6) : kind === 'photo' ? '🖼' : VEHICLES.find((x) => x.id === v)?.glyph ?? '✦';

  return (
    <div style={{ padding: '0 0 4px 30px', fontSize: 11 }}>
      <button
        data-testid={`leg-${index}-look`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        style={{
          background: 'transparent',
          border: `1px solid ${custom ? '#20c997' : '#2c3d5c'}`,
          color: '#9fb0c8',
          borderRadius: 999,
          padding: '1px 8px',
          fontSize: 10,
          cursor: 'pointer',
        }}
      >
        {summary} Vehicle and colour {open ? '▴' : '▾'}
      </button>
      {open && (
        <div
          data-testid={`leg-${index}-look-panel`}
          style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginTop: 5 }}
        >
          <select
            data-testid={`leg-${index}-vehicle`}
            aria-label={`Vehicle for leg ${index + 1}`}
            value={kind}
            onChange={(e) => {
              const next = e.target.value;
              if (next === 'emoji') onChange(index, { legVehicle: `emoji:${emoji || '🚀'}` });
              else if (next === 'photo') return;
              else onChange(index, { legVehicle: next, legPhoto: null });
            }}
            style={{ background: '#111c2e', color: '#e6edf5', border: '1px solid #34496b', borderRadius: 4, fontSize: 11, padding: '3px 4px' }}
          >
            {VEHICLES.map((x) => (
              <option key={x.id} value={x.id}>
                {x.glyph} {x.label}
              </option>
            ))}
            <option value="emoji">😀 An emoji</option>
            {kind === 'photo' && <option value="photo">🖼 My photo</option>}
          </select>
          {kind === 'emoji' && (
            <input
              data-testid={`leg-${index}-emoji`}
              aria-label="Emoji to use as the vehicle"
              value={emoji}
              maxLength={8}
              placeholder="🚀"
              onChange={(e) => {
                const val = [...e.target.value.trim()].slice(0, 4).join('');
                setEmoji(val);
                if (val) onChange(index, { legVehicle: `emoji:${val}` });
              }}
              style={{ width: 52, background: '#111c2e', color: '#e6edf5', border: '1px solid #34496b', borderRadius: 4, fontSize: 14, padding: '1px 4px' }}
            />
          )}
          <label style={{ cursor: 'pointer', border: '1px solid #2c3d5c', borderRadius: 4, padding: '2px 6px', color: '#9fb0c8' }}>
            🖼 Use a photo
            <input
              data-testid={`leg-${index}-photo`}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                try {
                  const url = await readPhoto(f);
                  onChange(index, { legVehicle: `photo:${photoKey(url)}`, legPhoto: url });
                } catch {
                  /* not an image the browser can read */
                }
              }}
            />
          </label>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            Line
            <ColorPicker
              testId={`leg-${index}-color`}
              label={`Line colour for leg ${index + 1}`}
              value={from.legColor ?? routeColor}
              alpha={false}
              onChange={(c) => onChange(index, { legColor: c })}
            />
          </span>
          {custom && (
            <button
              data-testid={`leg-${index}-look-reset`}
              onClick={() => {
                setEmoji('');
                onChange(index, { legVehicle: 'auto', legColor: null, legPhoto: null });
              }}
              style={{ background: 'transparent', border: 'none', color: '#9fb0c8', textDecoration: 'underline', fontSize: 10, cursor: 'pointer' }}
            >
              reset
            </button>
          )}
        </div>
      )}
    </div>
  );
}
