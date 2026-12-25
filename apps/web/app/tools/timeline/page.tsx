'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_PIN,
  homeOf,
  modeToCode,
  parseTimeline,
  timelineAsOneTrip,
  timelineYearSummaries,
  type TimelineSegment,
} from '@mapmotion/engine';
import { loadCountries, type CountryCollection } from '../../../lib/countries';
import { alpha2, makeCountryLookup } from '../../../lib/countryLookup';
import { ensureFlags, flagIfLoaded } from '../../../lib/flags';
import { drawWorld } from '../../../lib/worldMap';
import { encodeExtras } from '../../../lib/extras';
import { DEFAULT_EXTRAS } from '../../../lib/drawHud';
import { nameForPoint } from '../../../lib/nameAt';
import { ToolPage, btn, card, download, input, primary } from '../../../lib/toolsUi';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

export default function TimelinePage() {
  const [data, setData] = useState<CountryCollection | null>(null);
  const [segs, setSegs] = useState<TimelineSegment[] | null>(null);
  const [home, setHome] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const storyRef = useRef<HTMLCanvasElement>(null);
  const [storyYear, setStoryYear] = useState<number | null>(null);
  useEffect(() => void loadCountries().then(setData), []);

  const lookup = useMemo(() => (data ? makeCountryLookup(data) : null), [data]);
  const names = useMemo(() => new Map((data?.features ?? []).map((f) => [f.properties.a3, f.properties.name])), [data]);
  const years = useMemo(() => (segs && lookup ? timelineYearSummaries(segs, lookup, home) : []), [segs, lookup, home]);

  const read = async (fileList: FileList | null) => {
    setError(null);
    const files = Array.from(fileList ?? []);
    if (!files.length || !lookup) return;
    try {
      const parsed = parseTimeline(await Promise.all(files.map(async (f) => JSON.parse(await f.text()))));
      setSegs(parsed);
      const h = homeOf(parsed);
      setHome(h ? lookup(h) : null);
    } catch (e) {
      setSegs(null);
      setError(e instanceof SyntaxError ? "That file isn't JSON. Pick Timeline.json or the month files." : e instanceof Error ? e.message : String(e));
    }
  };

  useEffect(() => {
    if (!data || !years.length) return;
    void ensureFlags(years.flatMap((y) => y.countries.map((c) => alpha2(data, c))));
  }, [years, data]);

  const drawStory = async (year: number) => {
    const y = years.find((x) => x.year === year);
    const c = storyRef.current;
    if (!y || !c || !data) return;
    await ensureFlags(y.countries.map((a3) => alpha2(data, a3)));
    c.width = 1080;
    c.height = 1920;
    const g = c.getContext('2d')!;
    g.fillStyle = '#0b1020';
    g.fillRect(0, 0, 1080, 1920);
    g.fillStyle = '#e8590c';
    g.font = `800 150px ${FONT}`;
    g.textBaseline = 'top';
    g.fillText(String(year), 90, 140);
    g.fillStyle = '#ffffff';
    g.font = `700 60px ${FONT}`;
    g.fillText('my year in travel', 96, 310);
    const set = new Set(y.countries);
    drawWorld(g, data, { x: 40, y: 470, w: 1000, h: 500 }, (a3) => (set.has(a3) ? '#e8590c' : a3 === home ? '#4dabf7' : '#1d2742'), '#0b1020', 1.2);
    const stats: [string, string][] = [
      [String(y.countries.length), y.countries.length === 1 ? 'COUNTRY' : 'COUNTRIES'],
      ...(home ? [[String(y.daysAbroad), 'DAYS ABROAD'] as [string, string]] : []),
      [String(y.borderCrossings), 'BORDER CROSSINGS'],
    ];
    stats.forEach(([v, l], i) => {
      g.fillStyle = '#ffffff';
      g.font = `800 120px ${FONT}`;
      g.fillText(v, 96, 1040 + i * 200);
      g.fillStyle = 'rgba(255,255,255,0.6)';
      g.font = `600 36px ${FONT}`;
      g.fillText(l, 100, 1170 + i * 200);
    });
    y.countries.slice(0, 24).forEach((a3, i) => {
      const img = flagIfLoaded(alpha2(data, a3));
      if (img) g.drawImage(img, 560 + (i % 4) * 110, 1060 + Math.floor(i / 4) * 90, 96, 72);
    });
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.font = `600 30px ${FONT}`;
    g.fillText('made with MapMotion', 96, 1830);
    setStoryYear(year);
  };

  const animate = async (year: number) => {
    if (!segs) return;
    setBusy(year);
    try {
      const trip = timelineAsOneTrip(segs, { year });
      if (!trip) return;
      const named = await Promise.all(trip.stops.map((s) => (s.name ? Promise.resolve(s.name) : nameForPoint(s.coordinate).then((n) => n.name))));
      const s = trip.stops.map((st, i) => `${named[i]!.replace(/[~,]/g, ' ')},${st.coordinate[0].toFixed(4)},${st.coordinate[1].toFixed(4)}`).join('~');
      const params = new URLSearchParams({ s, l: trip.legModes.map(modeToCode).join(''), f: '9x16', style: 'liberty' });
      const x = encodeExtras({ title: `My ${year} in travel`, travel: { ...DEFAULT_EXTRAS, recap: true } }, { pin: DEFAULT_PIN, routeColor: '#e8590c' });
      if (x) params.set('x', x);
      window.location.href = `/editor?${params}`;
    } finally {
      setBusy(null);
    }
  };

  return (
    <ToolPage title="Google Timeline analyzer" intro="See how many days you spent abroad and how many borders you crossed each year, from a Google Timeline export. The file is read in this browser and never uploaded.">
      <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'minmax(0, 1fr)' }}>
        <div style={card}>
          <div style={{ fontSize: 13, opacity: 0.75, marginBottom: 8 }}>In Google Maps on your phone: Settings, Location and privacy, Export Timeline data. Takeout's monthly Semantic Location History files work too.</div>
          <input data-testid="analyzer-input" type="file" accept=".json,application/json" multiple disabled={!lookup} onChange={(e) => { void read(e.target.files); e.target.value = ''; }} />
          {error && <div data-testid="analyzer-error" style={{ color: '#ff8787', marginTop: 8 }}>{error}</div>}
          {segs && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 10, fontSize: 13 }}>
              Home country
              <select data-testid="analyzer-home" style={input} value={home ?? ''} onChange={(e) => setHome(e.target.value || null)}>
                <option value="">None: just map my travels</option>
                {[...names.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([a3, n]) => (
                  <option key={a3} value={a3}>{n}</option>
                ))}
              </select>
            </div>
          )}
        </div>
        {years.map((y) => (
          <div key={y.year} style={card} data-testid={`year-${y.year}`}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 22, alignItems: 'baseline' }}>
              <div style={{ fontSize: 24, fontWeight: 800 }}>{y.year}</div>
              {home && <div><b data-testid={`days-abroad-${y.year}`}>{y.daysAbroad}</b> days abroad</div>}
              <div><b data-testid={`crossings-${y.year}`}>{y.borderCrossings}</b> border crossings</div>
              <div><b data-testid={`countries-${y.year}`}>{y.countries.length}</b> {y.countries.length === 1 ? 'country' : 'countries'}</div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '10px 0' }}>
              {y.countries.map((a3) => {
                const img = data ? flagIfLoaded(alpha2(data, a3)) : null;
                return (
                  <span key={a3} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, background: '#111c2e', border: '1px solid #24334d', borderRadius: 999, padding: '2px 8px' }}>
                    {img && <img src={img.src} alt="" width={16} height={12} />}
                    {names.get(a3) ?? a3}
                  </span>
                );
              })}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button data-testid={`animate-${y.year}`} style={primary} disabled={busy !== null} onClick={() => void animate(y.year)}>{busy === y.year ? 'Naming places…' : `Animate ${y.year} as a video`}</button>
              <button data-testid={`story-${y.year}`} style={btn} onClick={() => void drawStory(y.year)}>Year-in-review picture</button>
            </div>
          </div>
        ))}
        <div style={{ ...card, display: storyYear ? 'grid' : 'none', gap: 10 }}>
          <canvas ref={storyRef} data-testid="story-canvas" style={{ width: 270, height: 480, borderRadius: 8 }} />
          <div><button data-testid="story-download" style={primary} onClick={() => storyRef.current?.toBlob((b) => b && download(b, `travel-${storyYear}.png`), 'image/png')}>Save the picture (PNG)</button></div>
        </div>
      </div>
    </ToolPage>
  );
}
