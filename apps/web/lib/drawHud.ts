import {
  formatDistance,
  formatDuration,
  popLabelsAt,
  tripCounterAt,
  type FrameState,
  type LngLat,
  type Project,
} from '@mapmotion/engine';
import type { Corner } from './layout';
import { drawRecap, type RecapData } from './drawRecap';
import { drawClouds } from './drawClouds';

/**
 * Travel extras on the 2D overlay: the distance and time counter, and the
 * place names that pop in at each stop. Like drawTitles, this is the one
 * place they're drawn, called by the preview and the exporter alike.
 */

export interface TravelExtras {
  counter: boolean;
  counterCorner: Corner;
  units: 'km' | 'mi';
  popLabels: boolean;
  vehicle: boolean;
  /** Vehicle size multiplier, 0.6–2. */
  vehicleSize: number;
  /** Vehicles as 3D models that turn and tilt with the camera. */
  vehicle3d?: boolean;
  /** Year recap: country counter with flags and a closing totals card. */
  recap?: boolean;
  /** Light up each country as the route reaches it. */
  recapLightUp?: boolean;
  /** One colour for every country, or a different pastel for each. */
  recapPalette?: 'single' | 'pastel';
  recapCard?: boolean;
  /** Split-flap "departures board" numbers. */
  recapBoard?: boolean;
  /** Your own figures for the card, when the map's count isn't the whole story. */
  recapKm?: number | null;
  recapCountries?: number | null;
  recapFlights?: number | null;
  recapPlaces?: number | null;
  /** Soft clouds drifting over the map. */
  clouds?: boolean;
  /** Flight lines lifted off the map with a shadow. */
  flightShadow?: boolean;
  /** Leave the MapMotion mark off the exported video. */
  noMark?: boolean;
  /** Seconds to hold the final frame after the last stop. */
  holdEnd?: number;
}

export const DEFAULT_EXTRAS: TravelExtras = {
  counter: false,
  counterCorner: 'tl',
  units: 'km',
  popLabels: false,
  vehicle: true,
  vehicleSize: 1,
};

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

export function drawHud(
  ctx: CanvasRenderingContext2D,
  project: Project,
  frame: FrameState,
  tMs: number,
  width: number,
  height: number,
  /** Map coordinate to canvas pixels, or null when it isn't on screen. */
  place: (ll: LngLat) => [number, number] | null,
  extras: TravelExtras,
  /** Where the map sits on this canvas (a corner card, or the whole frame). */
  mapBox?: { x: number; y: number; w: number; h: number },
  recap?: RecapData | null,
): void {
  const unit = Math.min(width, height);
  if (extras.clouds) {
    const b = mapBox ?? { x: 0, y: 0, w: width, h: height };
    ctx.save();
    ctx.beginPath();
    ctx.rect(b.x, b.y, b.w, b.h);
    ctx.clip();
    ctx.translate(b.x, b.y);
    drawClouds(ctx, tMs, b.w, b.h);
    ctx.restore();
  }
  const onCard = !!(extras.recap && recap && extras.recapCard !== false && tMs >= recap.cardFromMs);
  if (extras.popLabels && !onCard) drawPopLabels(ctx, project, tMs, place, unit, mapBox ?? { x: 0, y: 0, w: width, h: height });
  if (extras.counter && project.routes.length && !onCard) drawCounter(ctx, project, frame, width, height, unit, extras);
  if (extras.recap && recap) {
    const size = Math.round(unit * 0.034);
    const counterH = Math.round(size * 0.55) * 2 + Math.round(size * 0.62) + size * 1.15;
    drawRecap(ctx, recap, {
      counter: true,
      card: extras.recapCard !== false,
      board: extras.recapBoard === true,
      units: extras.units,
      corner: extras.counterCorner,
      below: extras.counter ? counterH + Math.round(unit * 0.012) : 0,
    }, tMs, width, height);
  }
}

function drawCounter(
  ctx: CanvasRenderingContext2D,
  project: Project,
  frame: FrameState,
  width: number,
  height: number,
  unit: number,
  extras: TravelExtras,
) {
  const c = tripCounterAt(project, frame);
  const size = Math.round(unit * 0.034);
  const small = Math.round(size * 0.62);
  const pad = Math.round(size * 0.55);
  const dist = formatDistance(c.meters, extras.units);
  const time = formatDuration(c.seconds);
  ctx.save();
  ctx.font = `700 ${size}px ${FONT}`;
  const wDist = ctx.measureText(dist).width;
  ctx.font = `600 ${small}px ${FONT}`;
  const wTime = ctx.measureText(time).width;
  const labelDist = 'DISTANCE';
  const labelTime = 'TRAVEL TIME';
  const wl1 = ctx.measureText(labelDist).width;
  const wl2 = ctx.measureText(labelTime).width;
  const colW = Math.max(wDist, wl1);
  const gap = size * 0.9;
  const boxW = pad * 2 + colW + gap + Math.max(wTime * 1.25, wl2);
  const boxH = pad * 2 + small + size * 1.15;
  const m = Math.round(unit * 0.045);
  const left = extras.counterCorner === 'tl' || extras.counterCorner === 'bl';
  const top = extras.counterCorner === 'tl' || extras.counterCorner === 'tr';
  const x = left ? m : width - m - boxW;
  const y = top ? m : height - m - boxH;
  ctx.fillStyle = 'rgba(9,15,26,0.86)';
  roundRect(ctx, x, y, boxW, boxH, size * 0.45);
  ctx.fill();
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,255,255,0.62)';
  ctx.font = `600 ${small}px ${FONT}`;
  ctx.fillText(labelDist, x + pad, y + pad);
  ctx.fillText(labelTime, x + pad + colW + gap, y + pad);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${size}px ${FONT}`;
  ctx.fillText(dist, x + pad, y + pad + small * 1.25);
  ctx.font = `700 ${Math.round(size * 0.8)}px ${FONT}`;
  ctx.fillText(time, x + pad + colW + gap, y + pad + small * 1.25 + size * 0.12);
  ctx.restore();
}

function drawPopLabels(
  ctx: CanvasRenderingContext2D,
  project: Project,
  tMs: number,
  place: (ll: LngLat) => [number, number] | null,
  unit: number,
  box: { x: number; y: number; w: number; h: number },
) {
  const size = Math.round(unit * 0.036);
  for (const l of popLabelsAt(project, tMs)) {
    const p = place(l.coordinate);
    if (!p || l.opacity <= 0.01) continue;
    const [px, py] = p;
    if (px < box.x || px > box.x + box.w || py < box.y || py > box.y + box.h) continue;
    ctx.save();
    ctx.globalAlpha = l.opacity;
    // Grow out of the pin.
    ctx.translate(px, py);
    ctx.scale(l.scale, l.scale);
    ctx.font = `700 ${size}px ${FONT}`;
    const tw = ctx.measureText(l.text).width;
    const padX = size * 0.6;
    const h = size * 1.7;
    const w = tw + padX * 2;
    const lift = size * 0.9;
    let bx = -w / 2;
    // Keep the card inside the map's box.
    const leftEdge = box.x - px;
    const rightEdge = box.x + box.w - px;
    if (bx < leftEdge + 4) bx = leftEdge + 4;
    if (bx + w > rightEdge - 4) bx = rightEdge - 4 - w;
    const by = -lift - h;
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, bx, by, w, h, h * 0.32);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-size * 0.35, by + h - 1);
    ctx.lineTo(size * 0.35, by + h - 1);
    ctx.lineTo(0, -lift * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1a1a2e';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(l.text, bx + padX, by + h / 2 + size * 0.04);
    ctx.restore();
  }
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
