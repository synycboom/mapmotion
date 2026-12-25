import type { CountryCollection } from './countries';

/**
 * Equal Earth projection (Šavrič, Patterson & Jenny, 2018): an equal-area
 * world map that keeps the continents' familiar shapes. Forward and inverse,
 * so a click on the drawn map can be turned back into a country.
 */
const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796;
const M = Math.sqrt(3) / 2;
export const EE_X = 2.70644, EE_Y = 1.31736;

export function equalEarth(lng: number, lat: number): [number, number] {
  const lam = (lng * Math.PI) / 180;
  const th = Math.asin(M * Math.sin((lat * Math.PI) / 180));
  const t2 = th * th, t6 = t2 * t2 * t2;
  const x = (lam * Math.cos(th)) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2)));
  const y = th * (A1 + A2 * t2 + t6 * (A3 + A4 * t2));
  return [x, y];
}

export function equalEarthInverse(x: number, y: number): [number, number] | null {
  let th = y;
  for (let i = 0; i < 12; i++) {
    const t2 = th * th, t6 = t2 * t2 * t2;
    const f = th * (A1 + A2 * t2 + t6 * (A3 + A4 * t2)) - y;
    const fp = A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2);
    const d = f / fp;
    th -= d;
    if (Math.abs(d) < 1e-9) break;
  }
  const t2 = th * th, t6 = t2 * t2 * t2;
  const lam = (M * x * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))) / Math.cos(th);
  const s = Math.sin(th) / M;
  if (Math.abs(lam) > Math.PI + 1e-6 || Math.abs(s) > 1) return null;
  return [(lam * 180) / Math.PI, (Math.asin(s) * 180) / Math.PI];
}

export interface MapFrame {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Fit the projection into a box, keeping its proportions. */
export function fitFrame(box: MapFrame): { k: number; ox: number; oy: number } {
  const k = Math.min(box.w / (2 * EE_X), box.h / (2 * EE_Y));
  return { k, ox: box.x + box.w / 2, oy: box.y + box.h / 2 };
}

export function drawWorld(
  ctx: CanvasRenderingContext2D,
  data: CountryCollection,
  box: MapFrame,
  fillFor: (a3: string) => string,
  stroke: string,
  lineWidth = 0.6,
): void {
  const { k, ox, oy } = fitFrame(box);
  for (const f of data.features) {
    const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as number[][][][];
    ctx.beginPath();
    for (const poly of polys) {
      for (const ring of poly) {
        ring.forEach(([lng, lat], i) => {
          const [x, y] = equalEarth(lng!, lat!);
          const px = ox + x * k, py = oy - y * k;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
      }
    }
    ctx.fillStyle = fillFor(f.properties.a3);
    ctx.fill('evenodd');
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

/** Screen point to [lng, lat], or null off the globe's outline. */
export function pickLngLat(box: MapFrame, px: number, py: number): [number, number] | null {
  const { k, ox, oy } = fitFrame(box);
  return equalEarthInverse((px - ox) / k, (oy - py) / k);
}
