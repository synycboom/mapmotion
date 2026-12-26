/**
 * 3D vehicles.
 *
 * Each model is a handful of simple solids (boxes, tubes, cones, flat
 * plates) described in code, and a tiny flat-shaded renderer draws it into a
 * small canvas for every frame: turned to the vehicle's heading and tilted
 * with the camera, so the plane banks into view as the map tilts and the car
 * shows its side as it turns. The picture is handed to MapLibre as the
 * vehicle's icon, so preview and export draw exactly the same thing.
 *
 * Model space: x to the right, y forward (the direction of travel), z up.
 * Everything fits in about one unit from the centre.
 */

type V3 = [number, number, number];
interface Face {
  pts: V3[];
  /** 'body' takes the leg's colour; anything else is a fixed colour. */
  color: string;
  normal: V3;
}

const BODY = 'body';
const GLASS = '#bcd9f2';
const DARK = '#262b33';
const WHITE = '#f3f5f7';
const GREY = '#aab4c0';
const METAL = '#5e6873';

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const centroid = (pts: V3[]): V3 => {
  const c: V3 = [0, 0, 0];
  for (const p of pts) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }
  return [c[0] / pts.length, c[1] / pts.length, c[2] / pts.length];
};

/** A face whose normal points away from `inside` (the solid's centre). */
function face(pts: V3[], color: string, inside: V3): Face {
  let n = norm(cross(sub(pts[1]!, pts[0]!), sub(pts[2]!, pts[0]!)));
  if (dot(n, sub(centroid(pts), inside)) < 0) n = [-n[0], -n[1], -n[2]];
  return { pts, color, normal: n };
}

/** An axis-aligned box from its centre and full sizes. */
function box(c: V3, s: V3, color: string): Face[] {
  const [x, y, z] = c, [w, l, h] = [s[0] / 2, s[1] / 2, s[2] / 2];
  const v = (i: number, j: number, k: number): V3 => [x + i * w, y + j * l, z + k * h];
  const q = (a: V3, b: V3, cc: V3, d: V3) => face([a, b, cc, d], color, c);
  return [
    q(v(-1, -1, 1), v(1, -1, 1), v(1, 1, 1), v(-1, 1, 1)),
    q(v(-1, -1, -1), v(1, -1, -1), v(1, 1, -1), v(-1, 1, -1)),
    q(v(-1, 1, -1), v(1, 1, -1), v(1, 1, 1), v(-1, 1, 1)),
    q(v(-1, -1, -1), v(1, -1, -1), v(1, -1, 1), v(-1, -1, 1)),
    q(v(1, -1, -1), v(1, 1, -1), v(1, 1, 1), v(1, -1, 1)),
    q(v(-1, -1, -1), v(-1, 1, -1), v(-1, 1, 1), v(-1, -1, 1)),
  ];
}

/**
 * A tube along one axis, from `a` to `b`, with radius ra at a and rb at b
 * (equal for a cylinder, 0 at one end for a cone). Capped ends.
 */
function tube(axis: 'x' | 'y' | 'z', a: number, b: number, ra: number, rb: number, at: [number, number], color: string, sides = 8, capColor = color): Face[] {
  const pt = (along: number, ang: number, r: number): V3 => {
    const u = Math.cos(ang) * r, w = Math.sin(ang) * r;
    if (axis === 'y') return [at[0] + u, along, at[1] + w];
    if (axis === 'x') return [along, at[0] + u, at[1] + w];
    return [at[0] + u, at[1] + w, along];
  };
  const mid = pt((a + b) / 2, 0, 0);
  const out: Face[] = [];
  for (let i = 0; i < sides; i++) {
    const t0 = (i / sides) * Math.PI * 2 + Math.PI / sides, t1 = ((i + 1) / sides) * Math.PI * 2 + Math.PI / sides;
    const quad = [pt(a, t0, ra), pt(a, t1, ra), pt(b, t1, rb), pt(b, t0, rb)];
    const pts = ra === 0 ? quad.slice(1) : rb === 0 ? [quad[0]!, quad[1]!, quad[2]!] : quad;
    out.push(face(pts, color, mid));
  }
  if (ra > 0) out.push(face(Array.from({ length: sides }, (_, i) => pt(a, (i / sides) * Math.PI * 2 + Math.PI / sides, ra)), capColor, mid));
  if (rb > 0) out.push(face(Array.from({ length: sides }, (_, i) => pt(b, (i / sides) * Math.PI * 2 + Math.PI / sides, rb)), capColor, mid));
  return out;
}

/** A flat outline (in the x-y plane at height z) given a thickness. */
function plate(outline: [number, number][], z: number, thick: number, color: string): Face[] {
  const top = outline.map(([x, y]) => [x, y, z + thick / 2] as V3);
  const bot = outline.map(([x, y]) => [x, y, z - thick / 2] as V3);
  const c = centroid([...top, ...bot]);
  const out: Face[] = [face(top, color, c), face(bot, color, c)];
  for (let i = 0; i < outline.length; i++) {
    const j = (i + 1) % outline.length;
    out.push(face([top[i]!, top[j]!, bot[j]!, bot[i]!], color, c));
  }
  return out;
}

/** A flat outline standing upright (in the y-z plane at x) with a thickness. */
function fin(outline: [number, number][], x: number, thick: number, color: string): Face[] {
  const a = outline.map(([y, z]) => [x + thick / 2, y, z] as V3);
  const b = outline.map(([y, z]) => [x - thick / 2, y, z] as V3);
  const c = centroid([...a, ...b]);
  const out: Face[] = [face(a, color, c), face(b, color, c)];
  for (let i = 0; i < outline.length; i++) {
    const j = (i + 1) % outline.length;
    out.push(face([a[i]!, a[j]!, b[j]!, b[i]!], color, c));
  }
  return out;
}

const wheels = (xs: number, ys: number[], r: number, z = r) =>
  ys.flatMap((y) => [-xs, xs].flatMap((x) => tube('x', x - 0.05 * Math.sign(x), x + 0.05 * Math.sign(x), r, r, [y, z], DARK, 8)));

const MODELS: Record<string, () => Face[]> = {
  plane: () => [
    ...tube('y', -0.7, 0.62, 0.13, 0.13, [0, 0.35], BODY, 10),
    ...tube('y', 0.62, 0.92, 0.13, 0.02, [0, 0.35], BODY, 10),
    ...tube('y', -0.98, -0.7, 0.04, 0.13, [0, 0.38], BODY, 10),
    ...plate([[-0.95, -0.22], [-0.16, 0.18], [0.16, 0.18], [0.95, -0.22], [0.95, -0.32], [0.16, -0.12], [-0.16, -0.12], [-0.95, -0.32]], 0.3, 0.04, GREY),
    ...plate([[-0.36, -0.9], [0, -0.7], [0.36, -0.9], [0.36, -0.97], [-0.36, -0.97]], 0.4, 0.03, GREY),
    ...fin([[-0.97, 0.45], [-0.72, 0.45], [-0.9, 0.78], [-0.98, 0.78]], 0, 0.04, BODY),
    ...tube('y', -0.06, 0.18, 0.06, 0.06, [-0.45, 0.2], METAL, 8),
    ...tube('y', -0.06, 0.18, 0.06, 0.06, [0.45, 0.2], METAL, 8),
    ...box([0, 0.72, 0.43], [0.14, 0.12, 0.05], GLASS),
  ],
  jet: () => [
    ...tube('y', -0.6, 0.45, 0.1, 0.1, [0, 0.35], WHITE, 10),
    ...tube('y', 0.45, 0.85, 0.1, 0.01, [0, 0.35], WHITE, 10),
    ...tube('y', -0.85, -0.6, 0.03, 0.1, [0, 0.38], WHITE, 10),
    ...plate([[-0.7, -0.25], [-0.1, 0.12], [0.1, 0.12], [0.7, -0.25], [0.7, -0.32], [0.1, -0.12], [-0.1, -0.12], [-0.7, -0.32]], 0.28, 0.03, BODY),
    ...tube('y', -0.7, -0.4, 0.06, 0.06, [-0.16, 0.42], BODY, 8),
    ...tube('y', -0.7, -0.4, 0.06, 0.06, [0.16, 0.42], BODY, 8),
    ...fin([[-0.85, 0.42], [-0.65, 0.42], [-0.82, 0.72], [-0.9, 0.72]], 0, 0.03, BODY),
    ...plate([[-0.28, -0.84], [0, -0.74], [0.28, -0.84], [0.28, -0.9], [-0.28, -0.9]], 0.72, 0.02, BODY),
    ...box([0, 0.55, 0.42], [0.12, 0.14, 0.05], GLASS),
  ],
  heli: () => [
    ...tube('y', -0.15, 0.35, 0.22, 0.22, [0, 0.35], BODY, 10),
    ...tube('y', 0.35, 0.55, 0.22, 0.08, [0, 0.35], GLASS, 10),
    ...tube('y', -0.95, -0.15, 0.04, 0.1, [0, 0.42], BODY, 8),
    ...fin([[-0.98, 0.4], [-0.85, 0.4], [-0.93, 0.65], [-1, 0.65]], 0, 0.03, BODY),
    ...box([0, 0.1, 0.62], [0.05, 0.05, 0.1], METAL),
    ...box([0, 0.1, 0.68], [1.7, 0.07, 0.015], METAL),
    ...box([0, 0.1, 0.68], [0.07, 1.7, 0.015], METAL),
    ...box([-0.2, 0.1, 0.06], [0.04, 0.8, 0.03], METAL),
    ...box([0.2, 0.1, 0.06], [0.04, 0.8, 0.03], METAL),
  ],
  car: () => [
    ...box([0, 0, 0.2], [0.5, 1.0, 0.2], BODY),
    ...box([0, -0.06, 0.38], [0.44, 0.52, 0.17], BODY),
    ...box([0, 0.21, 0.37], [0.42, 0.03, 0.13], GLASS),
    ...box([0, -0.33, 0.37], [0.4, 0.03, 0.12], GLASS),
    ...box([0.225, -0.06, 0.38], [0.005, 0.44, 0.12], GLASS),
    ...box([-0.225, -0.06, 0.38], [0.005, 0.44, 0.12], GLASS),
    ...wheels(0.26, [0.32, -0.32], 0.1),
  ],
  van: () => [
    ...box([0, 0, 0.36], [0.5, 1.0, 0.52], BODY),
    ...box([0, 0.0, 0.66], [0.5, 1.0, 0.08], WHITE),
    ...box([0, 0.5, 0.46], [0.44, 0.02, 0.2], GLASS),
    ...box([0.252, 0.3, 0.46], [0.005, 0.3, 0.18], GLASS),
    ...box([-0.252, 0.3, 0.46], [0.005, 0.3, 0.18], GLASS),
    ...wheels(0.26, [0.34, -0.34], 0.1),
  ],
  bus: () => [
    ...box([0, 0, 0.4], [0.5, 1.7, 0.56], BODY),
    ...box([0.252, -0.02, 0.5], [0.005, 1.5, 0.18], GLASS),
    ...box([-0.252, -0.02, 0.5], [0.005, 1.5, 0.18], GLASS),
    ...box([0, 0.852, 0.48], [0.44, 0.005, 0.24], GLASS),
    ...box([0, 0, 0.69], [0.44, 1.5, 0.03], WHITE),
    ...wheels(0.26, [0.55, -0.55], 0.11),
  ],
  lorry: () => [
    ...box([0, 0.62, 0.36], [0.5, 0.42, 0.5], BODY),
    ...box([0, 0.835, 0.46], [0.42, 0.01, 0.2], GLASS),
    ...box([0, -0.25, 0.42], [0.54, 1.25, 0.6], WHITE),
    ...box([0, -0.25, 0.135], [0.3, 1.25, 0.05], METAL),
    ...wheels(0.27, [0.6, -0.1, -0.7], 0.11),
  ],
  train: () => [
    ...box([0, -0.05, 0.3], [0.42, 1.3, 0.42], BODY),
    ...tube('y', 0.6, 0.95, 0.21, 0.05, [0, 0.3], BODY, 8),
    ...box([0.212, -0.05, 0.38], [0.005, 1.2, 0.12], GLASS),
    ...box([-0.212, -0.05, 0.38], [0.005, 1.2, 0.12], GLASS),
    ...box([0, -0.05, 0.53], [0.3, 1.25, 0.04], WHITE),
    ...box([0, -0.05, 0.08], [0.32, 1.3, 0.08], DARK),
  ],
  steam: () => [
    ...tube('y', -0.1, 0.7, 0.17, 0.17, [0, 0.34], BODY, 10, DARK),
    ...tube('z', 0.48, 0.72, 0.06, 0.08, [0, 0.55], DARK, 8),
    ...box([0, -0.35, 0.42], [0.44, 0.45, 0.5], BODY),
    ...box([0, -0.35, 0.7], [0.5, 0.5, 0.05], DARK),
    ...box([0.222, -0.3, 0.5], [0.005, 0.2, 0.14], GLASS),
    ...box([-0.222, -0.3, 0.5], [0.005, 0.2, 0.14], GLASS),
    ...box([0, 0.15, 0.1], [0.36, 1.2, 0.08], DARK),
    ...wheels(0.2, [0.45, 0.15, -0.15], 0.13),
    ...box([0, -0.85, 0.3], [0.4, 0.5, 0.34], DARK),
  ],
  ship: () => [
    ...plate([[-0.26, -0.85], [0.26, -0.85], [0.28, 0.35], [0, 0.98], [-0.28, 0.35]], 0.12, 0.24, BODY),
    ...plate([[-0.24, -0.82], [0.24, -0.82], [0.25, 0.35], [0, 0.92], [-0.25, 0.35]], 0.25, 0.02, '#c9b38f'),
    ...box([0, -0.25, 0.36], [0.4, 0.7, 0.2], WHITE),
    ...box([0, -0.2, 0.51], [0.32, 0.45, 0.12], WHITE),
    ...box([0.202, -0.25, 0.38], [0.005, 0.6, 0.06], GLASS),
    ...box([-0.202, -0.25, 0.38], [0.005, 0.6, 0.06], GLASS),
    ...tube('z', 0.55, 0.78, 0.08, 0.08, [0, -0.35], BODY, 8, DARK),
  ],
  sail: () => [
    ...plate([[-0.18, -0.6], [0.18, -0.6], [0.2, 0.2], [0, 0.75], [-0.2, 0.2]], 0.08, 0.14, BODY),
    ...plate([[-0.16, -0.57], [0.16, -0.57], [0.17, 0.2], [0, 0.68], [-0.17, 0.2]], 0.15, 0.02, '#c9b38f'),
    ...box([0, 0.05, 0.6], [0.03, 0.03, 0.9], METAL),
    ...fin([[0.07, 0.22], [-0.5, 0.22], [0.05, 1.0]], 0, 0.015, WHITE),
    ...fin([[0.1, 0.22], [0.6, 0.18], [0.1, 0.9]], 0, 0.015, '#e9ecef'),
  ],
};

export const MODEL_IDS = Object.keys(MODELS);
export const hasModel = (icon: string) => icon in MODELS;
const built = new Map<string, Face[]>();

function shade(hex: string, k: number): string {
  const m = /^#?([0-9a-f]{6})/i.exec(hex);
  const n = m ? parseInt(m[1]!, 16) : 0xe8590c;
  const r = Math.round(((n >> 16) & 255) * k), g = Math.round(((n >> 8) & 255) * k), b = Math.round((n & 255) * k);
  return `rgb(${Math.min(255, r)},${Math.min(255, g)},${Math.min(255, b)})`;
}

export interface ModelView {
  /** Vehicle heading relative to the screen's up, degrees clockwise. */
  heading: number;
  /** Camera tilt in degrees (0 = straight down). */
  pitch: number;
}

/** Image size of a rendered model, in pixels (drawn at 2× density). */
export const MODEL_PX = 128;

/**
 * Draw a model into a 2D context of MODEL_PX square. Returns false for an
 * icon with no model, leaving the canvas untouched.
 */
export function drawModel(ctx: CanvasRenderingContext2D, icon: string, color: string, view: ModelView): boolean {
  const make = MODELS[icon];
  if (!make) return false;
  let faces = built.get(icon);
  if (!faces) { faces = make(); built.set(icon, faces); }
  const S = MODEL_PX;
  const k = S * 0.4;
  const h = (view.heading * Math.PI) / 180;
  const p = (Math.max(0, Math.min(85, view.pitch)) * Math.PI) / 180;
  const ch = Math.cos(h), sh = Math.sin(h), cp = Math.cos(p), sp = Math.sin(p);
  const turn = (v: V3): V3 => [v[0] * ch + v[1] * sh, -v[0] * sh + v[1] * ch, v[2]];
  const toCamera: V3 = [0, -sp, cp];
  const light = norm([-0.45, 0.35, 0.82]);
  const air = icon === 'plane' || icon === 'jet' || icon === 'heli';

  ctx.clearRect(0, 0, S, S);
  // Ground shadow: lower and further away for aircraft, so they read as flying.
  const lift = air ? 0.55 : 0.02;
  const scx = S / 2 + 0.12 * k * (air ? 1 : 0.3), scy = S / 2 + (lift * sp + 0.06) * k;
  const g = ctx.createRadialGradient(scx, scy, 0, scx, scy, 0.6 * k);
  g.addColorStop(0, `rgba(0,0,0,${air ? 0.22 : 0.32})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.translate(scx, scy);
  ctx.scale(1, Math.max(0.35, cp));
  ctx.translate(-scx, -scy);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(scx, scy, 0.6 * k, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Lift the model so its middle sits on the route point.
  const zMid = 0.3;
  const drawn: Array<{ d: number; xy: [number, number][]; fill: string }> = [];
  for (const f of faces) {
    const n = turn(f.normal);
    if (dot(n, toCamera) <= 1e-3) continue;
    let depth = 0;
    const xy = f.pts.map((v0) => {
      const v = turn(v0);
      const z = v[2] - zMid;
      depth += z * cp - v[1] * sp;
      return [S / 2 + v[0] * k, S / 2 - (v[1] * cp + z * sp) * k] as [number, number];
    });
    const lit = 0.55 + 0.45 * Math.max(0, dot(n, light));
    drawn.push({ d: depth / f.pts.length, xy, fill: shade(f.color === BODY ? color : f.color, lit) });
  }
  drawn.sort((a, b) => a.d - b.d);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 0.8;
  for (const f of drawn) {
    ctx.beginPath();
    f.xy.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = f.fill;
    ctx.strokeStyle = f.fill;
    ctx.fill();
    ctx.stroke();
  }
  return true;
}
