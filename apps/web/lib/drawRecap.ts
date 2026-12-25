import { countriesAt, type CountryVisit, type RecapTotals } from '@mapmotion/engine';
import type { Corner } from './layout';
import { flagIfLoaded } from './flags';

/** Everything the recap overlay needs, worked out once per project. */
export interface RecapData {
  visits: CountryVisit[];
  /** alpha-3 → alpha-2, for flags. */
  a2: Record<string, string>;
  totals: RecapTotals;
  /** When the closing card starts, ms. */
  cardFromMs: number;
  durationMs: number;
}

export interface RecapLook {
  counter: boolean;
  card: boolean;
  /** Split-flap "departures board" numbers. */
  board: boolean;
  units: 'km' | 'mi';
  corner: Corner;
  /** Stack under the distance counter when both share a corner. */
  below: number;
}

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const MONO = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';

export function drawRecap(
  ctx: CanvasRenderingContext2D,
  data: RecapData,
  look: RecapLook,
  tMs: number,
  width: number,
  height: number,
): void {
  const unit = Math.min(width, height);
  const cardT = look.card ? (tMs - data.cardFromMs) / 600 : -1;
  if (look.counter && cardT < 1) {
    ctx.save();
    ctx.globalAlpha = cardT > 0 ? 1 - cardT : 1;
    drawCountryCounter(ctx, data, look, tMs, width, height, unit);
    ctx.restore();
  }
  if (cardT > 0) drawCard(ctx, data, look, tMs, width, height, unit, Math.min(1, cardT));
}

function drawCountryCounter(
  ctx: CanvasRenderingContext2D,
  data: RecapData,
  look: RecapLook,
  tMs: number,
  width: number,
  height: number,
  unit: number,
) {
  const codes = countriesAt(data.visits, tMs);
  const size = Math.round(unit * 0.034);
  const small = Math.round(size * 0.62);
  const pad = Math.round(size * 0.55);
  const flagH = Math.round(size * 0.8);
  const flagW = Math.round((flagH * 4) / 3);
  const shown = codes.slice(-6);
  const label = 'COUNTRIES';
  const value = String(codes.length);
  ctx.font = `600 ${small}px ${FONT}`;
  const wl = ctx.measureText(label).width;
  ctx.font = `700 ${size}px ${look.board ? MONO : FONT}`;
  const wv = look.board ? boardWidth(ctx, value, size) : ctx.measureText(value).width;
  const flagsW = shown.length ? shown.length * (flagW + 4) - 4 : 0;
  const boxW = pad * 2 + Math.max(wl, wv + (flagsW ? size * 0.5 + flagsW : 0));
  const boxH = pad * 2 + small + size * 1.15;
  const m = Math.round(unit * 0.045);
  const left = look.corner === 'tl' || look.corner === 'bl';
  const top = look.corner === 'tl' || look.corner === 'tr';
  const x = left ? m : width - m - boxW;
  const y = top ? m + look.below : height - m - boxH - look.below;
  ctx.fillStyle = 'rgba(9,15,26,0.86)';
  roundRect(ctx, x, y, boxW, boxH, size * 0.45);
  ctx.fill();
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,255,255,0.62)';
  ctx.font = `600 ${small}px ${FONT}`;
  ctx.fillText(label, x + pad, y + pad);
  const vy = y + pad + small * 1.25;
  if (look.board) drawBoard(ctx, value, x + pad, vy, size, tMs);
  else {
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.fillText(value, x + pad, vy);
  }
  let fx = x + pad + wv + size * 0.5;
  for (const code of shown) {
    const img = flagIfLoaded(data.a2[code] ?? '');
    const fy = vy + (size - flagH) / 2;
    if (img) {
      ctx.drawImage(img, fx, fy, flagW, flagH);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(fx, fy, flagW, flagH);
    }
    fx += flagW + 4;
  }
}

function drawCard(
  ctx: CanvasRenderingContext2D,
  data: RecapData,
  look: RecapLook,
  tMs: number,
  width: number,
  height: number,
  unit: number,
  fade: number,
) {
  const t = data.totals;
  // Numbers count up over the first 1.2 s of the card.
  const grow = Math.min(1, Math.max(0, (tMs - data.cardFromMs) / 1200));
  const g = 1 - (1 - grow) ** 3;
  const dist = look.units === 'mi' ? t.meters / 1609.344 : t.meters / 1000;
  const stats: [string, string][] = [
    [look.units === 'mi' ? 'MILES' : 'KILOMETRES', Math.round(dist * g).toLocaleString('en-US')],
    ['COUNTRIES', String(Math.round(t.countries * g))],
    ['OF THE WORLD', `${(t.worldShare * g).toFixed(t.worldShare < 10 ? 1 : 0)}%`],
    t.flights > 0 ? ['FLIGHTS', String(Math.round(t.flights * g))] : ['PLACES', String(Math.round(t.places * g))],
  ];
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.fillStyle = 'rgba(6,12,22,0.55)';
  ctx.fillRect(0, 0, width, height);
  const portrait = height > width;
  const cols = portrait ? 2 : 4;
  const rows = Math.ceil(stats.length / cols);
  const tileW = Math.min(width * (portrait ? 0.38 : 0.2), unit * 0.62);
  const tileH = unit * 0.2;
  const gap = unit * 0.025;
  const flagsCodes = data.visits.map((v) => v.code);
  const flagH = Math.round(unit * 0.045);
  const flagW = Math.round((flagH * 4) / 3);
  const perRow = Math.max(1, Math.floor((cols * tileW + (cols - 1) * gap) / (flagW + 6)));
  const flagRows = Math.min(3, Math.ceil(flagsCodes.length / perRow));
  const blockH = rows * tileH + (rows - 1) * gap + (flagRows ? gap * 1.5 + flagRows * (flagH + 6) : 0);
  const gridW = cols * tileW + (cols - 1) * gap;
  const x0 = (width - gridW) / 2;
  // Rise into place as it fades in.
  const y0 = (height - blockH) / 2 + (1 - fade) * unit * 0.04;
  stats.forEach(([label, value], i) => {
    const cx = x0 + (i % cols) * (tileW + gap);
    const cy = y0 + Math.floor(i / cols) * (tileH + gap);
    ctx.fillStyle = 'rgba(9,15,26,0.9)';
    roundRect(ctx, cx, cy, tileW, tileH, unit * 0.02);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const vs = Math.round(tileH * 0.36);
    if (look.board) {
      ctx.font = `700 ${vs}px ${MONO}`;
      const w = boardWidth(ctx, value, vs);
      drawBoard(ctx, value, cx + (tileW - w) / 2, cy + tileH * 0.16, vs, tMs);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${vs}px ${FONT}`;
      ctx.fillText(value, cx + tileW / 2, cy + tileH * 0.16, tileW * 0.92);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = `600 ${Math.round(tileH * 0.13)}px ${FONT}`;
    ctx.fillText(label, cx + tileW / 2, cy + tileH * 0.66, tileW * 0.92);
  });
  let fy = y0 + rows * tileH + (rows - 1) * gap + gap * 1.5;
  for (let r = 0; r < flagRows; r++) {
    const row = flagsCodes.slice(r * perRow, (r + 1) * perRow);
    const rowW = row.length * (flagW + 6) - 6;
    let fx = (width - rowW) / 2;
    row.forEach((code, j) => {
      const k = r * perRow + j;
      // Flags drop in one after another.
      const a = Math.min(1, Math.max(0, (tMs - data.cardFromMs - 300 - k * 60) / 250));
      const img = flagIfLoaded(data.a2[code] ?? '');
      if (img && a > 0) {
        ctx.globalAlpha = fade * a;
        ctx.drawImage(img, fx, fy, flagW, flagH);
      }
      fx += flagW + 6;
    });
    fy += flagH + 6;
  }
  ctx.restore();
}

/** Width of a split-flap string: one fixed cell per character. */
function boardWidth(_ctx: CanvasRenderingContext2D, text: string, size: number): number {
  return text.length * size * 0.72;
}

/**
 * Split-flap "departures board" digits: each character sits on its own dark
 * cell with a hinge line, and flips briefly through a blank whenever it
 * changes (approximated by a short flicker keyed to time).
 */
function drawBoard(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, tMs: number) {
  const cw = size * 0.66;
  const ch = size * 1.08;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(size * 0.9)}px ${MONO}`;
  [...text].forEach((c, i) => {
    const cx = x + i * size * 0.72;
    ctx.fillStyle = '#1b1f27';
    roundRect(ctx, cx, y - size * 0.04, cw, ch, size * 0.1);
    ctx.fill();
    ctx.fillStyle = '#ffd43b';
    ctx.fillText(c, cx + cw / 2, y + ch / 2 - size * 0.02);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(cx, y - size * 0.04 + ch / 2 - 0.75, cw, 1.5);
    // A faint sweep across the top half, so the cell reads as a flap.
    const phase = ((tMs / 90 + i * 1.7) % 10) / 10;
    if (phase < 0.08) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(cx, y - size * 0.04, cw, ch / 2);
    }
  });
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
