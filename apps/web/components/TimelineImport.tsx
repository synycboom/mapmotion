'use client';

import { useMemo, useState } from 'react';
import {
  parseTimeline,
  timelineAsOneTrip,
  timelineTrips,
  timelineYears,
  type TimelineSegment,
  type TimelineTrip,
  type TravelMode,
  type TripStop,
} from '@mapmotion/engine';
import { nameForPoint } from '../lib/nameAt';

export interface TimelinePick {
  stops: TripStop[];
  legModes: TravelMode[];
  /** Whole-year pick: turn on the year recap too. */
  recap: boolean;
  year?: number;
}

const TRANSPORT: { id: string; label: string; modes: TravelMode[] }[] = [
  { id: 'air', label: 'Flights', modes: ['air'] },
  { id: 'train', label: 'Trains', modes: ['train'] },
  { id: 'road', label: 'Car, bus, motorbike', modes: ['car', 'bus', 'moto'] },
  { id: 'sea', label: 'Boats', modes: ['sea'] },
  { id: 'slow', label: 'Walking, cycling', modes: ['walk', 'bike'] },
];

const fmtDate = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/**
 * Google Timeline import. Reads the export in the browser (nothing is
 * uploaded), then offers each trip away from home, or a whole year as one
 * recap video.
 */
export function TimelineImport({ onImport, disabled }: { onImport: (pick: TimelinePick) => void; disabled?: boolean }) {
  const [segs, setSegs] = useState<TimelineSegment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set(['slow']));
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

  const years = useMemo(() => (segs ? timelineYears(segs) : []), [segs]);
  const skipModes = useMemo(() => TRANSPORT.filter((t) => off.has(t.id)).flatMap((t) => t.modes), [off]);
  const inYear = useMemo(
    () => (segs && year !== null ? segs.filter((s) => new Date(s.startMs).getUTCFullYear() === year) : segs ?? []),
    [segs, year],
  );
  const trips = useMemo(() => timelineTrips(inYear, { skipModes }), [inYear, skipModes]);
  const whole = useMemo(() => (inYear.length ? timelineAsOneTrip(inYear, { skipModes }) : null), [inYear, skipModes]);

  const read = async (files: FileList | null) => {
    setError(null);
    if (!files?.length) return;
    try {
      const jsons = [];
      for (const f of Array.from(files)) {
        if (f.size > 200 * 1024 * 1024) throw new Error(`${f.name} is over 200 MB.`);
        jsons.push(JSON.parse(await f.text()));
      }
      const parsed = parseTimeline(jsons);
      setSegs(parsed);
      const ys = timelineYears(parsed);
      setYear(ys[ys.length - 1] ?? null);
    } catch (e) {
      setSegs(null);
      setError(e instanceof SyntaxError ? "That file isn't JSON. Pick the Timeline.json (or the month files) from your export." : e instanceof Error ? e.message : String(e));
    }
  };

  const choose = async (trip: TimelineTrip, recap: boolean) => {
    setBusy(true);
    try {
      // Name each place: the export's own name, else the nearest town.
      const names = await Promise.all(trip.stops.map((s) => (s.name ? Promise.resolve(s.name) : nameForPoint(s.coordinate).then((n) => n.name))));
      onImport({
        stops: trip.stops.map((s, i) => ({ name: names[i]!, coordinate: s.coordinate })),
        legModes: trip.legModes,
        recap,
        ...(year !== null ? { year } : {}),
      });
    } finally {
      setBusy(false);
    }
  };

  const km = (m: number) => `${Math.round(m / 1000).toLocaleString('en-US')} km`;

  return (
    <div data-testid="timeline-import" style={{ marginTop: 10, fontSize: 12 }}>
      <button
        data-testid="timeline-open"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        style={{ background: 'transparent', border: '1px dashed #34496b', color: '#9fb0c8', borderRadius: 6, padding: '6px 10px', width: '100%', textAlign: 'left', cursor: 'pointer', fontSize: 12 }}
      >
        🗓 Import Google Timeline {open ? '▴' : '▾'}
      </button>
      {open && (
        <div style={{ padding: '8px 2px 0', display: 'grid', gap: 7 }}>
          <div style={{ opacity: 0.6, fontSize: 11 }}>
            Export your Timeline from Google Maps (Settings, Location and privacy, Export Timeline data), then pick
            Timeline.json here. Takeout month files work too. The file is read in this browser and never uploaded.
          </div>
          <input
            data-testid="timeline-input"
            type="file"
            accept=".json,application/json"
            multiple
            disabled={disabled || busy}
            onChange={(e) => {
              void read(e.target.files);
              e.target.value = '';
            }}
          />
          {error && <div data-testid="timeline-error" style={{ color: '#ff8787' }}>{error}</div>}
          {segs && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                Year
                <select
                  data-testid="timeline-year"
                  value={year ?? ''}
                  onChange={(e) => setYear(e.target.value ? Number(e.target.value) : null)}
                  style={{ background: '#111c2e', color: '#e6edf5', border: '1px solid #34496b', borderRadius: 4, fontSize: 12 }}
                >
                  {years.map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                  <option value="">All years</option>
                </select>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {TRANSPORT.map((t) => (
                  <label key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 3, fontSize: 11 }}>
                    <input
                      data-testid={`timeline-mode-${t.id}`}
                      type="checkbox"
                      checked={!off.has(t.id)}
                      onChange={(e) =>
                        setOff((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.delete(t.id);
                          else next.add(t.id);
                          return next;
                        })
                      }
                    />
                    {t.label}
                  </label>
                ))}
              </div>
              {whole && (
                <button
                  data-testid="timeline-whole"
                  disabled={disabled || busy}
                  onClick={() => void choose(whole, true)}
                  style={{ background: '#e8590c', color: '#fff', border: 'none', borderRadius: 6, padding: '7px 10px', cursor: 'pointer', fontSize: 12, textAlign: 'left' }}
                >
                  {busy ? 'Naming places…' : `★ ${year ?? 'Everything'} as one recap video: ${whole.stops.length} places, ${km(whole.meters)}`}
                </button>
              )}
              <div style={{ opacity: 0.6 }}>{trips.length ? 'Or one trip:' : 'No trips away from home found in this period.'}</div>
              <ol data-testid="timeline-trips" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 4, maxHeight: 220, overflowY: 'auto' }}>
                {trips.map((t, i) => (
                  <li key={i}>
                    <button
                      data-testid={`timeline-trip-${i}`}
                      disabled={disabled || busy}
                      onClick={() => void choose(t, false)}
                      style={{ width: '100%', background: '#111c2e', color: '#e6edf5', border: '1px solid #24334d', borderRadius: 6, padding: '6px 8px', textAlign: 'left', cursor: 'pointer', fontSize: 11 }}
                    >
                      {fmtDate(t.startMs)} – {fmtDate(t.endMs)} · {t.stops.length} places · {km(t.meters)}
                    </button>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      )}
    </div>
  );
}
