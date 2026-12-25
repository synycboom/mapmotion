import { WORLD_COUNTRIES } from '@mapmotion/engine';
import type { CountryCollection } from './countries';
import { drawWorld } from './worldMap';
import { flagIfLoaded } from './flags';

export type PassportLook = 'passport' | 'paper' | 'night' | 'bold';
export type PassportShape = 'story' | 'square' | 'wide';
export const PASSPORT_LOOKS: { id: PassportLook; label: string }[] = [
  { id: 'passport', label: 'Passport' },
  { id: 'paper', label: 'Paper' },
  { id: 'night', label: 'Night' },
  { id: 'bold', label: 'Bold' },
];
export const PASSPORT_SHAPES: { id: PassportShape; label: string; w: number; h: number }[] = [
  { id: 'story', label: 'Story 9:16', w: 1080, h: 1920 },
  { id: 'square', label: 'Square', w: 1080, h: 1080 },
  { id: 'wide', label: 'Wide 16:9', w: 1920, h: 1080 },
];

const THEMES: Record<PassportLook, { bg: string; ink: string; muted: string; land: string; visited: string; border: string; accent: string }> = {
  passport: { bg: '#14284b', ink: '#e9c46a', muted: 'rgba(233,196,106,0.7)', land: '#24406e', visited: '#e9c46a', border: '#14284b', accent: '#e9c46a' },
  paper: { bg: '#f4ecdb', ink: '#3b2f22', muted: 'rgba(59,47,34,0.65)', land: '#e2d6bd', visited: '#c8553d', border: '#f4ecdb', accent: '#c8553d' },
  night: { bg: '#0b1020', ink: '#ffffff', muted: 'rgba(255,255,255,0.65)', land: '#1d2742', visited: '#38d9a9', border: '#0b1020', accent: '#38d9a9' },
  bold: { bg: '#ff6b35', ink: '#1a1a2e', muted: 'rgba(26,26,46,0.7)', land: '#ff9f6b', visited: '#1a1a2e', border: '#ff6b35', accent: '#ffffff' },
};

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

export function drawPassport(
  canvas: HTMLCanvasElement,
  data: CountryCollection,
  visited: Set<string>,
  a2Of: (a3: string) => string,
  continents: number,
  look: PassportLook,
  shape: PassportShape,
  title: string,
): void {
  const spec = PASSPORT_SHAPES.find((s) => s.id === shape)!;
  canvas.width = spec.w;
  canvas.height = spec.h;
  const g = canvas.getContext('2d')!;
  const t = THEMES[look];
  const W = spec.w, H = spec.h, u = Math.min(W, H);
  g.fillStyle = t.bg;
  g.fillRect(0, 0, W, H);
  // A thin inset frame, like a document page.
  g.strokeStyle = t.muted;
  g.lineWidth = u * 0.004;
  g.strokeRect(u * 0.035, u * 0.035, W - u * 0.07, H - u * 0.07);
  const pad = u * 0.08;
  g.fillStyle = t.muted;
  g.font = `600 ${Math.round(u * 0.026)}px ${FONT}`;
  g.textBaseline = 'top';
  g.fillText('TRAVEL RECORD', pad, pad);
  g.fillStyle = t.ink;
  g.font = `800 ${Math.round(u * 0.06)}px ${FONT}`;
  g.fillText(title, pad, pad + u * 0.045, W - pad * 2);
  const n = visited.size;
  // The map: across the middle (story, square), or the right two thirds (wide).
  const wide = shape === 'wide';
  const mapBox = wide
    ? { x: W * 0.36, y: H * 0.2, w: W * 0.6, h: H * 0.62 }
    : { x: pad * 0.6, y: H * (shape === 'story' ? 0.3 : 0.26), w: W - pad * 1.2, h: H * (shape === 'story' ? 0.3 : 0.4) };
  drawWorld(g, data, mapBox, (a3) => (visited.has(a3) ? t.visited : t.land), t.border, u * 0.0012);
  // Numbers.
  const stats: [string, string][] = [
    [String(n), 'COUNTRIES'],
    [`${((n / WORLD_COUNTRIES) * 100).toFixed(n / WORLD_COUNTRIES < 0.1 ? 1 : 0)}%`, 'OF THE WORLD'],
    [`${continents}/6`, 'CONTINENTS'],
  ];
  const sx = pad, sy = wide ? H * 0.32 : mapBox.y + mapBox.h + u * 0.06;
  stats.forEach(([v, l], i) => {
    const x = wide ? sx : sx + i * ((W - pad * 2) / 3);
    const y = wide ? sy + i * u * 0.17 : sy;
    g.fillStyle = t.ink;
    g.font = `800 ${Math.round(u * 0.085)}px ${FONT}`;
    g.fillText(v, x, y);
    g.fillStyle = t.muted;
    g.font = `600 ${Math.round(u * 0.024)}px ${FONT}`;
    g.fillText(l, x, y + u * 0.095);
  });
  // Flags, in rows, as many as fit.
  const codes = [...visited].map(a2Of).filter(Boolean).sort();
  const fh = Math.round(u * 0.04), fw = Math.round((fh * 4) / 3), gap = Math.round(fh * 0.25);
  const fx0 = pad, fy0 = wide ? H - pad - fh * 2 - gap : sy + u * 0.17;
  const perRow = Math.max(1, Math.floor((W - pad * 2 + gap) / (fw + gap)));
  const rows = Math.max(1, Math.floor((H - pad - fy0) / (fh + gap)));
  codes.slice(0, perRow * rows).forEach((a2, i) => {
    const img = flagIfLoaded(a2);
    const x = fx0 + (i % perRow) * (fw + gap);
    const y = fy0 + Math.floor(i / perRow) * (fh + gap);
    if (img) g.drawImage(img, x, y, fw, fh);
  });
  g.fillStyle = t.muted;
  g.font = `600 ${Math.round(u * 0.02)}px ${FONT}`;
  g.textAlign = 'right';
  g.textBaseline = 'bottom';
  g.fillText('made with MapMotion', W - pad, H - u * 0.05);
  g.textAlign = 'left';
}
