/**
 * Sea lanes for ferry legs.
 *
 * There is no free public sea router, so the web app builds a small water
 * mask (from the map's own vector tiles) around the two ports and this module
 * finds a path across it. Everything here is pure and works in grid cells, so
 * it is cheap to test: the caller turns lng/lat into cells and back.
 *
 * The path keeps off the coast (a cost that grows near land), then is pulled
 * straight wherever open water allows and rounded off, so a ferry reads as a
 * boat line rather than a staircase of pixels.
 */

import type { LngLat } from './types';

export interface WaterGrid {
  width: number;
  height: number;
  /** 1 where the cell is water, 0 on land. Row-major, length width*height. */
  water: Uint8Array;
}

export type Cell = [number, number];

/** Web Mercator world coordinates in 0..1 (x east, y south). */
export function toWorld([lng, lat]: LngLat): [number, number] {
  const s = Math.sin((Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180);
  return [lng / 360 + 0.5, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
}

export function fromWorld([x, y]: [number, number]): LngLat {
  const lng = (x - 0.5) * 360;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
  return [lng, lat];
}

/**
 * Fill polygon rings into a mask with the even-odd rule, testing cell centres.
 * Rings are in grid coordinates. `clip` limits the fill to a box of cells, so
 * a tile's buffer area never paints over its neighbour.
 */
export function fillRings(
  grid: WaterGrid,
  rings: readonly (readonly [number, number][])[],
  clip: [number, number, number, number] = [0, 0, grid.width, grid.height],
): void {
  const [cx0, cy0, cx1, cy1] = clip;
  let minY = Infinity, maxY = -Infinity;
  for (const r of rings) for (const p of r) {
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  }
  const y0 = Math.max(cy0, Math.floor(minY), 0);
  const y1 = Math.min(cy1, Math.ceil(maxY), grid.height);
  const xs: number[] = [];
  for (let row = y0; row < y1; row++) {
    const y = row + 0.5;
    xs.length = 0;
    for (const r of rings) {
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const a = r[i]!, b = r[j]!;
        if (a[1] > y !== b[1] > y) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(cx0, 0, Math.ceil(xs[k]! - 0.5));
      const to = Math.min(cx1, grid.width, Math.floor(xs[k + 1]! - 0.5) + 1);
      for (let col = from; col < to; col++) grid.water[row * grid.width + col] = 1;
    }
  }
}

/** Chamfer distance (in cells) from each water cell to the nearest land. */
export function distanceToLand(grid: WaterGrid): Float32Array {
  const { width: w, height: h, water } = grid;
  const big = 1e9;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = water[i] ? big : 0;
  const D = 1, DD = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!d[i]) continue;
    let v = d[i]!;
    if (x > 0) v = Math.min(v, d[i - 1]! + D);
    if (y > 0) {
      v = Math.min(v, d[i - w]! + D);
      if (x > 0) v = Math.min(v, d[i - w - 1]! + DD);
      if (x < w - 1) v = Math.min(v, d[i - w + 1]! + DD);
    }
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (!d[i]) continue;
    let v = d[i]!;
    if (x < w - 1) v = Math.min(v, d[i + 1]! + D);
    if (y < h - 1) {
      v = Math.min(v, d[i + w]! + D);
      if (x < w - 1) v = Math.min(v, d[i + w + 1]! + DD);
      if (x > 0) v = Math.min(v, d[i + w - 1]! + DD);
    }
    d[i] = v;
  }
  // The grid edge is not land: cap so open sea at the border isn't "far".
  for (let i = 0; i < d.length; i++) if (d[i]! > 1e8) d[i] = Math.max(w, h);
  return d;
}

/** The nearest water cell to `c` (breadth first), or null if none in range. */
export function nearestWater(grid: WaterGrid, c: Cell, maxRadius = Infinity): Cell | null {
  const { width: w, height: h, water } = grid;
  const x0 = Math.max(0, Math.min(w - 1, Math.round(c[0])));
  const y0 = Math.max(0, Math.min(h - 1, Math.round(c[1])));
  if (water[y0 * w + x0]) return [x0, y0];
  // Rings of growing radius; pick the closest by true distance in each ring.
  const limit = Math.min(maxRadius, Math.max(w, h));
  for (let r = 1; r <= limit; r++) {
    let best: Cell | null = null;
    let bestD = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = x0 + dx, y = y0 + dy;
        if (x < 0 || y < 0 || x >= w || y >= h || !water[y * w + x]) continue;
        const dd = dx * dx + dy * dy;
        if (dd < bestD) { bestD = dd; best = [x, y]; }
      }
    }
    if (best) return best;
  }
  return null;
}

/** Label connected water bodies (4-connected). 0 = land. */
export function waterBodies(grid: WaterGrid): { label: Int32Array; sizes: number[] } {
  const { width: w, height: h, water } = grid;
  const label = new Int32Array(w * h);
  const sizes = [0];
  const stack: number[] = [];
  for (let i = 0; i < label.length; i++) {
    if (!water[i] || label[i]) continue;
    const id = sizes.length;
    let size = 0;
    stack.push(i);
    label[i] = id;
    while (stack.length) {
      const c = stack.pop()!;
      size++;
      const x = c % w, y = (c - x) / w;
      if (x > 0 && water[c - 1] && !label[c - 1]) { label[c - 1] = id; stack.push(c - 1); }
      if (x < w - 1 && water[c + 1] && !label[c + 1]) { label[c + 1] = id; stack.push(c + 1); }
      if (y > 0 && water[c - w] && !label[c - w]) { label[c - w] = id; stack.push(c - w); }
      if (y < h - 1 && water[c + w] && !label[c + w]) { label[c + w] = id; stack.push(c + w); }
    }
    sizes.push(size);
  }
  return { label, sizes };
}

/**
 * Snap both ports into the same body of water. A town centre often sits by a
 * pond or a canal that never reaches the sea, so the nearest water is not
 * enough: look a little further for a body both ends touch, and prefer the
 * one that keeps the walk to the shore short (then the bigger one).
 */
export function snapEnds(grid: WaterGrid, a: Cell, b: Cell): [Cell, Cell] | null {
  const { width: w, height: h } = grid;
  const { label, sizes } = waterBodies(grid);
  const radius = Math.max(8, Math.round(Math.max(w, h) * 0.12));
  const near = (c: Cell) => {
    const best = new Map<number, { cell: Cell; d: number }>();
    const cx = Math.round(c[0]), cy = Math.round(c[1]);
    for (let dy = -radius; dy <= radius; dy++) {
      const y = cy + dy;
      if (y < 0 || y >= h) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        const x = cx + dx;
        if (x < 0 || x >= w) continue;
        const l = label[y * w + x]!;
        if (!l) continue;
        const d = Math.hypot(dx, dy);
        const cur = best.get(l);
        if (!cur || d < cur.d) best.set(l, { cell: [x, y], d });
      }
    }
    return best;
  };
  const na = near(a), nb = near(b);
  let pick: [Cell, Cell] | null = null;
  let score = Infinity;
  for (const [l, ea] of na) {
    const eb = nb.get(l);
    if (!eb) continue;
    // Small bodies (a pond, a fountain) cost extra so the sea wins.
    const s = ea.d + eb.d + (sizes[l]! < 200 ? radius * 2 : 0);
    if (s < score) { score = s; pick = [ea.cell, eb.cell]; }
  }
  if (pick) return pick;
  const fa = nearestWater(grid, a), fb = nearestWater(grid, b);
  return fa && fb && label[fa[1] * w + fa[0]] === label[fb[1] * w + fb[0]] ? [fa, fb] : null;
}

class Heap {
  private ids: number[] = [];
  private keys: number[] = [];
  get size() { return this.ids.length; }
  push(id: number, key: number) {
    const ids = this.ids, keys = this.keys;
    let i = ids.length;
    ids.push(id); keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p]! <= key) break;
      ids[i] = ids[p]!; keys[i] = keys[p]!;
      i = p;
    }
    ids[i] = id; keys[i] = key;
  }
  pop(): number {
    const ids = this.ids, keys = this.keys;
    const top = ids[0]!;
    const lastId = ids.pop()!, lastKey = keys.pop()!;
    if (ids.length) {
      let i = 0;
      const n = ids.length;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i, mk = lastKey;
        if (l < n && keys[l]! < mk) { m = l; mk = keys[l]!; }
        if (r < n && keys[r]! < mk) { m = r; mk = keys[r]!; }
        if (m === i) break;
        ids[i] = ids[m]!; keys[i] = keys[m]!;
        i = m;
      }
      ids[i] = lastId; keys[i] = lastKey;
    }
    return top;
  }
}

export interface SeaPathOptions {
  /** How strongly the path avoids the coast. 0 hugs it. */
  coastPenalty?: number;
  /** Cells a pulled-straight segment keeps between itself and land. */
  clearance?: number;
}

/**
 * A water path from `start` to `end` (grid cells), or null when the two are
 * not joined by water inside the grid. The ends snap to the nearest water.
 */
export function seaPath(grid: WaterGrid, start: Cell, end: Cell, opts: SeaPathOptions = {}): Cell[] | null {
  const { width: w, height: h, water } = grid;
  const ends = snapEnds(grid, start, end);
  if (!ends) return null;
  const [a, b] = ends;
  const dist = distanceToLand(grid);
  const penalty = opts.coastPenalty ?? 6;
  const startId = a[1] * w + a[0];
  const goalId = b[1] * w + b[0];
  const g = new Float64Array(w * h).fill(Infinity);
  const from = new Int32Array(w * h).fill(-1);
  const closed = new Uint8Array(w * h);
  const heap = new Heap();
  const hx = b[0], hy = b[1];
  g[startId] = 0;
  heap.push(startId, Math.hypot(a[0] - hx, a[1] - hy));
  const DX = [1, -1, 0, 0, 1, 1, -1, -1];
  const DY = [0, 0, 1, -1, 1, -1, 1, -1];
  let found = false;
  while (heap.size) {
    const id = heap.pop();
    if (closed[id]) continue;
    if (id === goalId) { found = true; break; }
    closed[id] = 1;
    const x = id % w, y = (id - x) / w;
    for (let k = 0; k < 8; k++) {
      const nx = x + DX[k]!, ny = y + DY[k]!;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const nid = ny * w + nx;
      if (!water[nid] || closed[nid]) continue;
      // No squeezing diagonally between two land cells.
      if (k >= 4 && (!water[y * w + nx] || !water[ny * w + x])) continue;
      const len = k >= 4 ? Math.SQRT2 : 1;
      const cost = g[id]! + len * (1 + penalty / (1 + dist[nid]!));
      if (cost < g[nid]!) {
        g[nid] = cost;
        from[nid] = id;
        heap.push(nid, cost + Math.hypot(nx - hx, ny - hy));
      }
    }
  }
  if (!found) return null;
  const cells: Cell[] = [];
  for (let id = goalId; id !== -1; id = from[id]!) {
    const x = id % w;
    cells.push([x, (id - x) / w]);
    if (id === startId) break;
  }
  cells.reverse();
  return pullStraight(grid, dist, cells, opts.clearance ?? 1.5);
}

/** Is the straight segment p→q all water with at least `clear` cells to land? */
export function clearLine(grid: WaterGrid, dist: Float32Array, p: Cell, q: Cell, clear: number): boolean {
  const steps = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) * 2) + 1;
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const x = Math.round(p[0] + (q[0] - p[0]) * t);
    const y = Math.round(p[1] + (q[1] - p[1]) * t);
    const i = y * grid.width + x;
    if (!grid.water[i]) return false;
    // Ends may sit by the shore (that's where ports are).
    if (s > 0 && s < steps && dist[i]! < clear) {
      const nearEnd = Math.min(s, steps - s) / 2 < clear + 1;
      if (!nearEnd) return false;
    }
  }
  return true;
}

/** Keep only the corners a straight line can't skip (string pulling). */
export function pullStraight(grid: WaterGrid, dist: Float32Array, cells: Cell[], clear: number): Cell[] {
  if (cells.length <= 2) return cells;
  const out: Cell[] = [cells[0]!];
  let i = 0;
  while (i < cells.length - 1) {
    let j = cells.length - 1;
    // Binary-ish search from the far end would miss bays; scan down instead,
    // with a stride so long paths stay fast.
    const stride = Math.max(1, Math.floor((j - i) / 400));
    while (j > i + 1 && !clearLine(grid, dist, cells[i]!, cells[j]!, clear)) j -= stride;
    if (j <= i) j = i + 1;
    out.push(cells[j]!);
    i = j;
  }
  return out;
}

/** Corner-cutting smoothing (Chaikin), keeping both ends. */
export function smoothPath<T extends [number, number]>(pts: T[], iterations = 2): T[] {
  let cur = pts;
  for (let it = 0; it < iterations && cur.length > 2; it++) {
    const next: T[] = [cur[0]!];
    for (let i = 0; i < cur.length - 1; i++) {
      const p = cur[i]!, q = cur[i + 1]!;
      next.push([p[0] * 0.75 + q[0] * 0.25, p[1] * 0.75 + q[1] * 0.25] as T);
      next.push([p[0] * 0.25 + q[0] * 0.75, p[1] * 0.25 + q[1] * 0.75] as T);
    }
    next.push(cur[cur.length - 1]!);
    cur = next;
  }
  return cur;
}

/** Plan the tile request for a sea route: zoom, world box and grid size. */
export interface SeaPlan {
  zoom: number;
  /** World box (0..1 units, x may run past 1 when crossing the date line). */
  box: [number, number, number, number];
  cell: number;
  width: number;
  height: number;
  tiles: Array<{ z: number; x: number; y: number; wx: number }>;
}

export function planSeaGrid(a: LngLat, b: LngLat, margin = 0.35, maxTiles = 16, maxCells = 640): SeaPlan | null {
  let [ax, ay] = toWorld(a);
  let [bx, by] = toWorld(b);
  // Go the short way round the world.
  if (bx - ax > 0.5) bx -= 1;
  else if (ax - bx > 0.5) bx += 1;
  const span = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
  // At least ~25 km of water around short crossings.
  const pad = Math.max(span * margin, 25 / 40075);
  let x0 = Math.min(ax, bx) - pad, x1 = Math.max(ax, bx) + pad;
  let y0 = Math.max(0, Math.min(ay, by) - pad), y1 = Math.min(1, Math.max(ay, by) + pad);
  // Square-ish boxes route around headlands that a thin box would cut off.
  const sx = x1 - x0, sy = y1 - y0;
  if (sx < sy * 0.6) { const e = (sy * 0.6 - sx) / 2; x0 -= e; x1 += e; }
  if (sy < sx * 0.6) {
    const e = (sx * 0.6 - sy) / 2;
    y0 = Math.max(0, y0 - e); y1 = Math.min(1, y1 + e);
  }
  if (x1 - x0 > 1) return null;
  let zoom = 12;
  const count = (z: number) => {
    const n = 2 ** z;
    return (Math.floor(x1 * n) - Math.floor(x0 * n) + 1) * (Math.floor(y1 * n) - Math.floor(y0 * n) + 1);
  };
  while (zoom > 1 && count(zoom) > maxTiles) zoom--;
  const n = 2 ** zoom;
  const tiles: SeaPlan['tiles'] = [];
  for (let ty = Math.floor(y0 * n); ty <= Math.floor(y1 * n); ty++) {
    if (ty < 0 || ty >= n) continue;
    for (let tx = Math.floor(x0 * n); tx <= Math.floor(x1 * n); tx++) {
      tiles.push({ z: zoom, x: ((tx % n) + n) % n, y: ty, wx: tx });
    }
  }
  const cell = Math.max(x1 - x0, y1 - y0) / maxCells;
  return {
    zoom,
    box: [x0, y0, x1, y1],
    cell,
    width: Math.ceil((x1 - x0) / cell),
    height: Math.ceil((y1 - y0) / cell),
    tiles,
  };
}

/** World coordinate → grid cell for a plan, and back. */
export function worldToCell(plan: SeaPlan, [x, y]: [number, number]): Cell {
  return [(x - plan.box[0]) / plan.cell, (y - plan.box[1]) / plan.cell];
}
export function cellToLngLat(plan: SeaPlan, [cx, cy]: Cell): LngLat {
  const p = fromWorld([plan.box[0] + (cx + 0.5) * plan.cell, plan.box[1] + (cy + 0.5) * plan.cell]);
  // Keep longitudes continuous across the date line; the renderer unwraps.
  return p;
}

/**
 * Route across a filled grid and return lng/lat points, ends exactly at the
 * two ports. Null when no water path exists in the grid.
 */
export function seaRouteOnGrid(plan: SeaPlan, grid: WaterGrid, a: LngLat, b: LngLat): LngLat[] | null {
  let [ax, ay] = toWorld(a);
  let [bx, by] = toWorld(b);
  if (bx - ax > 0.5) bx -= 1;
  else if (ax - bx > 0.5) bx += 1;
  if (ax < plan.box[0]) ax += 1;
  if (ax > plan.box[2]) ax -= 1;
  const cells = seaPath(grid, worldToCell(plan, [ax, ay]), worldToCell(plan, [bx, by]));
  if (!cells) return null;
  const smooth = smoothPath(cells.map((c) => [c[0], c[1]] as [number, number]), 3);
  const pts = smooth.map((c) => cellToLngLat(plan, c));
  return [[...a], ...pts, [...b]];
}
