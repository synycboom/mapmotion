'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { parseTimeline, WORLD_COUNTRIES } from '@mapmotion/engine';
import { loadCountries, type CountryCollection } from '../../../lib/countries';
import { alpha2, makeCountryLookup } from '../../../lib/countryLookup';
import { continentOf } from '../../../lib/continents';
import { ensureFlags } from '../../../lib/flags';
import { drawWorld, pickLngLat } from '../../../lib/worldMap';
import { drawPassport, PASSPORT_LOOKS, PASSPORT_SHAPES, type PassportLook, type PassportShape } from '../../../lib/passportImage';
import { ToolPage, btn, card, download, input, primary } from '../../../lib/toolsUi';

const KEY = 'mapmotion.visited.v1';

export default function CountriesPage() {
  const [data, setData] = useState<CountryCollection | null>(null);
  const [visited, setVisited] = useState<Set<string>>(new Set());
  const [hover, setHover] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [look, setLook] = useState<PassportLook>('passport');
  const [shape, setShape] = useState<PassportShape>('story');
  const [title, setTitle] = useState('Countries I’ve visited');
  const [note, setNote] = useState<string | null>(null);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(900);

  useEffect(() => {
    void loadCountries().then(setData);
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]');
      if (Array.isArray(saved)) setVisited(new Set(saved.filter((s) => typeof s === 'string')));
    } catch {
      /* nothing saved */
    }
    // Size the map to the box it sits in, which follows the page width.
    const box = boxRef.current;
    if (!box) return;
    const onResize = () => setWidth(Math.max(200, Math.min(916, box.clientWidth)));
    onResize();
    const ro = new ResizeObserver(onResize);
    ro.observe(box);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify([...visited]));
    } catch {
      /* storage full or off */
    }
  }, [visited]);

  const lookup = useMemo(() => (data ? makeCountryLookup(data) : null), [data]);
  const a2Of = (a3: string) => (data ? alpha2(data, a3) : '');
  const names = useMemo(() => new Map((data?.features ?? []).map((f) => [f.properties.a3, f.properties.name])), [data]);
  const continents = useMemo(() => new Set([...visited].map((a3) => continentOf(a2Of(a3)) ?? '').filter((c) => c && c !== 'Antarctica')).size, [visited, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const height = Math.round(width * 0.49);
  const box = { x: 0, y: 0, w: width, h: height };
  useEffect(() => {
    const c = mapRef.current;
    if (!c || !data) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = width * dpr;
    c.height = height * dpr;
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, height);
    drawWorld(g, data, box, (a3) => (visited.has(a3) ? '#e8590c' : a3 === hover ? '#34496b' : '#1f2d47'), '#0b1322', 0.6);
  }, [data, visited, hover, width]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!data) return;
    void ensureFlags([...visited].map(a2Of)).then(() => {
      if (previewRef.current) drawPassport(previewRef.current, data, visited, a2Of, continents, look, shape, title);
    });
  }, [data, visited, look, shape, title, continents]); // eslint-disable-line react-hooks/exhaustive-deps

  const at = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const ll = pickLngLat(box, e.clientX - r.left, e.clientY - r.top);
    return ll && lookup ? lookup(ll) : null;
  };
  const toggle = (a3: string) =>
    setVisited((prev) => {
      const next = new Set(prev);
      if (next.has(a3)) next.delete(a3);
      else next.add(a3);
      return next;
    });

  const fromTimeline = async (fileList: FileList | null) => {
    const files = Array.from(fileList ?? []);
    if (!files.length || !lookup) return;
    try {
      const segs = parseTimeline(await Promise.all(files.map(async (f) => JSON.parse(await f.text()))));
      const found = new Set<string>();
      for (const s of segs) {
        const c = s.kind === 'visit' ? lookup(s.coordinate) : lookup(s.to);
        if (c) found.add(c);
      }
      setVisited((prev) => new Set([...prev, ...found]));
      setNote(`Added ${found.size} countries from your Timeline. The file stayed in this browser.`);
    } catch (e) {
      setNote(e instanceof Error ? e.message : "That file couldn't be read.");
    }
  };

  const matches = query.trim().length >= 2 ? [...names.entries()].filter(([, n]) => n.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 8) : [];
  const n = visited.size;

  return (
    <ToolPage title="Countries you've visited" intro="Tap the countries you've been to, or fill them in from a Google Timeline export. Then save a passport-style picture to share.">
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'minmax(0, 1fr)' }}>
        <div style={card}>
          <div data-testid="visited-stats" style={{ display: 'flex', flexWrap: 'wrap', gap: 22, marginBottom: 12 }}>
            <div><div style={{ fontSize: 30, fontWeight: 800 }}>{n}</div><div style={{ fontSize: 11, opacity: 0.6 }}>COUNTRIES</div></div>
            <div><div style={{ fontSize: 30, fontWeight: 800 }}>{((n / WORLD_COUNTRIES) * 100).toFixed(1)}%</div><div style={{ fontSize: 11, opacity: 0.6 }}>OF {WORLD_COUNTRIES}</div></div>
            <div><div style={{ fontSize: 30, fontWeight: 800 }}>{continents}/6</div><div style={{ fontSize: 11, opacity: 0.6 }}>CONTINENTS</div></div>
          </div>
          <div ref={boxRef} style={{ width: '100%', minWidth: 0 }}>
          <canvas
            ref={mapRef}
            data-testid="visited-map"
            style={{ width, height, cursor: 'pointer', display: 'block' }}
            onMouseMove={(e) => setHover(at(e))}
            onMouseLeave={() => setHover(null)}
            onClick={(e) => {
              const c = at(e);
              if (c) toggle(c);
            }}
          />
          </div>
          <div style={{ minHeight: 18, fontSize: 12, opacity: 0.75, marginTop: 4 }}>{hover ? `${names.get(hover)}${visited.has(hover) ? ' · visited' : ''}` : 'Tap a country to mark it.'}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10, alignItems: 'center' }}>
            <div style={{ position: 'relative' }}>
              <input data-testid="visited-search" style={input} placeholder="Find a country…" value={query} onChange={(e) => setQuery(e.target.value)} />
              {matches.length > 0 && (
                <ul style={{ position: 'absolute', zIndex: 5, listStyle: 'none', margin: 0, padding: 4, background: '#0f1a2b', border: '1px solid #34496b', borderRadius: 6, minWidth: 220 }}>
                  {matches.map(([a3, name]) => (
                    <li key={a3}>
                      <button data-testid={`visited-pick-${a3}`} style={{ ...btn, width: '100%', textAlign: 'left', border: 'none', background: 'transparent' }} onClick={() => { toggle(a3); setQuery(''); }}>
                        {visited.has(a3) ? '✓ ' : ''}{name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <label style={{ ...btn, display: 'inline-block' }}>
              Fill from Google Timeline
              <input data-testid="visited-timeline" type="file" accept=".json,application/json" multiple style={{ display: 'none' }} onChange={(e) => { void fromTimeline(e.target.files); e.target.value = ''; }} />
            </label>
            <button data-testid="visited-clear" style={btn} onClick={() => setVisited(new Set())} disabled={!n}>Clear all</button>
          </div>
          {note && <div data-testid="visited-note" style={{ fontSize: 12, marginTop: 8, opacity: 0.8 }}>{note}</div>}
        </div>

        <div style={{ ...card, display: 'grid', gap: 10 }}>
          <div style={{ fontWeight: 700 }}>Passport picture</div>
          <input data-testid="passport-title" style={{ ...input, maxWidth: 420 }} value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} aria-label="Title on the picture" />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {PASSPORT_LOOKS.map((l) => (
              <button key={l.id} data-testid={`look-${l.id}`} aria-pressed={look === l.id} style={look === l.id ? primary : btn} onClick={() => setLook(l.id)}>{l.label}</button>
            ))}
            <span style={{ width: 12 }} />
            {PASSPORT_SHAPES.map((s) => (
              <button key={s.id} data-testid={`shape-${s.id}`} aria-pressed={shape === s.id} style={shape === s.id ? primary : btn} onClick={() => setShape(s.id)}>{s.label}</button>
            ))}
          </div>
          <canvas ref={previewRef} data-testid="passport-preview" style={{ width: shape === 'wide' ? 'min(100%, 640px)' : 'min(100%, 320px)', height: 'auto', borderRadius: 8, border: '1px solid #24334d' }} />
          <div>
            <button
              data-testid="passport-download"
              style={primary}
              disabled={!data}
              onClick={() => previewRef.current?.toBlob((b) => b && download(b, `countries-${shape}.png`), 'image/png')}
            >
              Save the picture (PNG)
            </button>
          </div>
          <div style={{ fontSize: 11, opacity: 0.5 }}>Your countries are kept in this browser only. Flags: flag-icons (MIT). Borders: Natural Earth.</div>
        </div>
      </div>
    </ToolPage>
  );
}
