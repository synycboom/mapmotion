'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  CA4_COUNTRIES,
  SCHENGEN_COUNTRIES,
  SCHENGEN_RULE,
  TURKEY_RULE,
  ca4Report,
  countryDays,
  icsFile,
  parseTimeline,
  rollingReport,
  staysIn,
  type Stay,
} from '@mapmotion/engine';
import { loadCountries } from '../../../lib/countries';
import { makeCountryLookup } from '../../../lib/countryLookup';
import { ToolPage, btn, card, download, input, primary } from '../../../lib/toolsUi';

type Area = 'schengen' | 'turkey' | 'ca4';
const AREAS: { id: Area; label: string; countries: string[]; rule: string; sources: { label: string; href: string }[] }[] = [
  {
    id: 'schengen',
    label: 'Schengen 90/180',
    countries: SCHENGEN_COUNTRIES,
    rule: 'Up to 90 days in any 180-day period across the Schengen area. The day you arrive and the day you leave both count.',
    sources: [
      { label: 'European Commission short-stay calculator', href: 'https://home-affairs.ec.europa.eu/policies/schengen/schengen-visas/short-stay-calculator_en' },
      { label: 'Swiss SEM: rules of calculation', href: 'https://www.bj.admin.ch/sem/en/home/themen/einreise/aufenthaltsrechner/berechnungsregeln.html' },
    ],
  },
  {
    id: 'turkey',
    label: 'Turkey 90/180',
    countries: ['TUR'],
    rule: 'For many nationalities, up to 90 days in any 180-day period in Türkiye. Check which rule applies to your passport.',
    sources: [{ label: 'Türkiye Ministry of Foreign Affairs: visa information', href: 'https://www.mfa.gov.tr/visa-information-for-foreigners.en.mfa' }],
  },
  {
    id: 'ca4',
    label: 'CA-4 90 days',
    countries: CA4_COUNTRIES,
    rule: 'Guatemala, El Salvador, Honduras and Nicaragua share one 90-day allowance, counted from the day you first enter any of them. Border officers decide whether a new entry after leaving the region starts a fresh 90 days.',
    sources: [],
  },
];

const KEY = 'mapmotion.stays.v1';
const today = () => new Date().toISOString().slice(0, 10);
const fmt = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export default function VisaPage() {
  const [area, setArea] = useState<Area>('schengen');
  const [all, setAll] = useState<Record<Area, Stay[]>>({ schengen: [], turkey: [], ca4: [] });
  const [date, setDate] = useState(today());
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      if (s && typeof s === 'object') setAll({ schengen: s.schengen ?? [], turkey: s.turkey ?? [], ca4: s.ca4 ?? [] });
    } catch {
      /* nothing saved */
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch {
      /* storage off */
    }
  }, [all]);

  const spec = AREAS.find((a) => a.id === area)!;
  const stays = all[area];
  const setStays = (next: Stay[]) => setAll((prev) => ({ ...prev, [area]: next }));
  const valid = stays.filter((s) => s.entry && s.exit && s.exit >= s.entry);

  const rolling = useMemo(() => (area === 'ca4' ? null : rollingReport(valid, date, area === 'turkey' ? TURKEY_RULE : SCHENGEN_RULE)), [area, valid, date]);
  const ca4 = useMemo(() => (area === 'ca4' ? ca4Report(valid, date) : null), [area, valid, date]);

  const fromTimeline = async (fileList: FileList | null) => {
    // Copy the files now: the input is cleared straight after this call.
    const files = Array.from(fileList ?? []);
    if (!files.length) return;
    try {
      const texts = await Promise.all(files.map((f) => f.text()));
      const data = await loadCountries();
      if (!data) throw new Error('Country borders could not be loaded.');
      const segs = parseTimeline(texts.map((t) => JSON.parse(t)));
      const found = staysIn(countryDays(segs, makeCountryLookup(data)), spec.countries);
      const key = (s: Stay) => `${s.entry}|${s.exit}`;
      const have = new Set(stays.map(key));
      setStays([...stays, ...found.filter((s) => !have.has(key(s)))].sort((a, b) => a.entry.localeCompare(b.entry)));
      setNote(`Found ${found.length} ${found.length === 1 ? 'stay' : 'stays'} in your Timeline. The file stayed in this browser.`);
    } catch (e) {
      setNote(e instanceof Error ? e.message : "That file couldn't be read.");
    }
  };

  const reminders = (): { date: string; title: string; description: string }[] => {
    const out: { date: string; title: string; description: string }[] = [];
    if (rolling?.stayUntil) out.push({ date: rolling.stayUntil, title: `${spec.label}: last day you can stay`, description: `Arriving or staying from ${fmt(date)}, this is the last day within ${spec.label}.` });
    if (rolling && rolling.earliestEntry !== date) out.push({ date: rolling.earliestEntry, title: `${spec.label}: you can enter again`, description: 'From this day you have days available again.' });
    if (ca4?.lastDay) out.push({ date: ca4.lastDay, title: 'CA-4: day 90 of your stay', description: 'The last day of the 90-day CA-4 allowance for this stay.' });
    return out;
  };
  const googleLink = (e: { date: string; title: string; description: string }) => {
    const d = e.date.replace(/-/g, '');
    const next = new Date(Date.parse(`${e.date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10).replace(/-/g, '');
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(e.title)}&dates=${d}/${next}&details=${encodeURIComponent(e.description)}`;
  };

  return (
    <ToolPage title="Stay calculators" intro="Track how many days you have left under the Schengen and Turkey 90/180 rules and the CA-4 90 days. Your trips stay in this browser.">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
        {AREAS.map((a) => (
          <button key={a.id} data-testid={`area-${a.id}`} aria-pressed={area === a.id} style={area === a.id ? primary : btn} onClick={() => setArea(a.id)}>{a.label}</button>
        ))}
      </div>
      <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'minmax(0, 1fr)' }}>
        <div style={card}>
          <div style={{ fontSize: 13, opacity: 0.8, marginBottom: 10 }}>{spec.rule}</div>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>Your stays</div>
          <div data-testid="stays" style={{ display: 'grid', gap: 6 }}>
            {stays.map((s, i) => (
              <div key={i} style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: 13 }}>
                <label>In <input data-testid={`stay-entry-${i}`} type="date" style={input} value={s.entry} onChange={(e) => setStays(stays.map((x, j) => (j === i ? { ...x, entry: e.target.value } : x)))} /></label>
                <label>Out <input data-testid={`stay-exit-${i}`} type="date" style={input} value={s.exit} onChange={(e) => setStays(stays.map((x, j) => (j === i ? { ...x, exit: e.target.value } : x)))} /></label>
                {s.entry && s.exit && s.exit < s.entry && <span style={{ color: '#ff8787' }}>Out is before In</span>}
                <button aria-label={`Remove stay ${i + 1}`} style={{ ...btn, padding: '4px 8px' }} onClick={() => setStays(stays.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            <button data-testid="add-stay" style={btn} onClick={() => setStays([...stays, { entry: date, exit: date }])}>+ Add a stay</button>
            <label style={{ ...btn, display: 'inline-block' }}>
              Import from Google Timeline
              <input data-testid="stays-timeline" type="file" accept=".json,application/json" multiple style={{ display: 'none' }} onChange={(e) => { void fromTimeline(e.target.files); e.target.value = ''; }} />
            </label>
            {stays.length > 0 && <button style={btn} onClick={() => setStays([])}>Clear</button>}
          </div>
          {note && <div data-testid="stays-note" style={{ fontSize: 12, marginTop: 8, opacity: 0.8 }}>{note}</div>}
        </div>

        <div style={card} data-testid="visa-result">
          <label style={{ fontSize: 13 }}>
            {area === 'ca4' ? 'Count up to' : 'Arriving or checking on'}{' '}
            <input data-testid="check-date" type="date" style={input} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </label>
          {rolling && (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, margin: '14px 0' }}>
                <div><div data-testid="days-used" style={{ fontSize: 30, fontWeight: 800, color: rolling.over ? '#ff8787' : undefined }}>{rolling.used}</div><div style={{ fontSize: 11, opacity: 0.6 }}>DAYS USED IN THE 180 BEFORE</div></div>
                <div><div data-testid="days-left" style={{ fontSize: 30, fontWeight: 800 }}>{rolling.remaining}</div><div style={{ fontSize: 11, opacity: 0.6 }}>DAYS LEFT</div></div>
              </div>
              <div data-testid="visa-advice" style={{ fontSize: 14, lineHeight: 1.6 }}>
                {rolling.over && <div style={{ color: '#ff8787' }}>On {fmt(date)} you're over the limit by {rolling.used - 90} days.</div>}
                {rolling.stayUntil ? (
                  <div>Arriving on {fmt(date)}, you can stay until <b>{fmt(rolling.stayUntil)}</b> and must leave by the end of that day.</div>
                ) : (
                  <div>You can't enter on {fmt(date)}. The earliest day you can enter again is <b>{fmt(rolling.earliestEntry)}</b>.</div>
                )}
                {rolling.busiest && <div style={{ opacity: 0.75 }}>Your busiest day so far was {fmt(rolling.busiest.date)}, with {rolling.busiest.used} days in its window.</div>}
              </div>
              <svg data-testid="visa-chart" viewBox="0 0 360 80" style={{ width: '100%', maxWidth: 720, marginTop: 12, background: '#0b1322', borderRadius: 6 }} role="img" aria-label="Days used over the last 180 days">
                <line x1="0" x2="360" y1={80 - (90 / 90) * 70} y2={80 - (90 / 90) * 70} stroke="#ff8787" strokeDasharray="3 3" strokeWidth="0.6" />
                {rolling.series.map((p, i) => (
                  <rect key={p.date} x={i * 2} width={1.6} y={80 - Math.min(1, p.used / 90) * 70} height={Math.min(1, p.used / 90) * 70} fill={p.inArea ? '#e8590c' : '#34496b'} />
                ))}
              </svg>
              <div style={{ fontSize: 11, opacity: 0.55 }}>Days used on each of the 180 days up to {fmt(date)}. Orange days are days in the area; the dashed line is 90.</div>
            </>
          )}
          {ca4 && (
            <div style={{ margin: '14px 0', fontSize: 14, lineHeight: 1.6 }}>
              <div style={{ display: 'flex', gap: 24 }}>
                <div><div data-testid="days-used" style={{ fontSize: 30, fontWeight: 800, color: ca4.over ? '#ff8787' : undefined }}>{ca4.used}</div><div style={{ fontSize: 11, opacity: 0.6 }}>DAYS IN THIS STAY</div></div>
                <div><div data-testid="days-left" style={{ fontSize: 30, fontWeight: 800 }}>{ca4.remaining}</div><div style={{ fontSize: 11, opacity: 0.6 }}>OF 90 LEFT</div></div>
              </div>
              {ca4.lastDay ? <div data-testid="visa-advice">Day 90 of this stay is <b>{fmt(ca4.lastDay)}</b>.</div> : <div data-testid="visa-advice">No stay in the region up to {fmt(date)}.</div>}
            </div>
          )}
          {reminders().length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12, alignItems: 'center' }}>
              <button data-testid="ics-download" style={btn} onClick={() => download(new Blob([icsFile(reminders())], { type: 'text/calendar' }), `${area}-reminders.ics`)}>Add reminders (.ics)</button>
              {reminders().map((e) => (
                <a key={e.date + e.title} data-testid="gcal-link" href={googleLink(e)} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: '#9fb0c8' }}>Google Calendar: {e.title.split(': ')[1]}</a>
              ))}
            </div>
          )}
        </div>
        <div style={{ fontSize: 12, opacity: 0.6, lineHeight: 1.6 }}>
          This is a planning aid, not legal advice. Border officers have the final say, and rules differ by passport.
          {spec.sources.length > 0 && <> Official sources: {spec.sources.map((s, i) => <span key={s.href}>{i > 0 && ' · '}<a href={s.href} target="_blank" rel="noreferrer" style={{ color: '#9fb0c8' }}>{s.label}</a></span>)}.</>}
        </div>
      </div>
    </ToolPage>
  );
}
