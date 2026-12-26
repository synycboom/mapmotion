/**
 * A tiny Mapbox Vector Tile reader: just enough to pull polygon rings and a
 * string property out of one layer. The sea-lane router only needs the
 * 'water' layer's polygons, so a full decoder library would be dead weight.
 */

export interface MvtPolygon {
  /** Rings in tile units (0..extent). */
  rings: [number, number][][];
  props: Record<string, string | number | boolean>;
}

export interface MvtLayer {
  name: string;
  extent: number;
  polygons: MvtPolygon[];
}

class Reader {
  pos = 0;
  constructor(readonly buf: Uint8Array, readonly end = buf.length) {}
  varint(): number {
    let result = 0;
    let shift = 0;
    for (;;) {
      const b = this.buf[this.pos++]!;
      result += (b & 0x7f) * 2 ** shift;
      if (b < 0x80) return result;
      shift += 7;
    }
  }
  skip(wire: number) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) this.pos += this.varint();
    else if (wire === 5) this.pos += 4;
    else throw new Error(`bad wire type ${wire}`);
  }
  sub(): Reader {
    const len = this.varint();
    const r = new Reader(this.buf, this.pos + len);
    r.pos = this.pos;
    this.pos += len;
    return r;
  }
  string(): string {
    const len = this.varint();
    const s = new TextDecoder().decode(this.buf.subarray(this.pos, this.pos + len));
    this.pos += len;
    return s;
  }
  packed(): number[] {
    const r = this.sub();
    const out: number[] = [];
    while (r.pos < r.end) out.push(r.varint());
    return out;
  }
}

const zigzag = (n: number) => (n % 2 === 1 ? -(n + 1) / 2 : n / 2);

function readValue(r: Reader): string | number | boolean {
  let v: string | number | boolean = '';
  while (r.pos < r.end) {
    const tag = r.varint();
    const field = Math.floor(tag / 8), wire = tag & 7;
    if (field === 1) v = r.string();
    else if (field === 2) {
      v = new DataView(r.buf.buffer, r.buf.byteOffset + r.pos, 4).getFloat32(0, true);
      r.pos += 4;
    } else if (field === 3) {
      v = new DataView(r.buf.buffer, r.buf.byteOffset + r.pos, 8).getFloat64(0, true);
      r.pos += 8;
    } else if (field === 4 || field === 5) v = r.varint();
    else if (field === 6) v = zigzag(r.varint());
    else if (field === 7) v = r.varint() !== 0;
    else r.skip(wire);
  }
  return v;
}

function decodeRings(geom: number[]): [number, number][][] {
  const rings: [number, number][][] = [];
  let x = 0, y = 0, i = 0;
  let ring: [number, number][] | null = null;
  while (i < geom.length) {
    const cmd = geom[i]! & 7;
    const count = geom[i]! >> 3;
    i++;
    if (cmd === 1 || cmd === 2) {
      for (let k = 0; k < count; k++) {
        x += zigzag(geom[i++]!);
        y += zigzag(geom[i++]!);
        if (cmd === 1) {
          if (ring && ring.length) rings.push(ring);
          ring = [];
        }
        ring!.push([x, y]);
      }
    } else if (cmd === 7) {
      if (ring && ring.length) rings.push(ring);
      ring = null;
    }
  }
  if (ring && ring.length) rings.push(ring);
  return rings;
}

/** Polygon features of one named layer, or null when the tile has none. */
export function readPolygons(data: Uint8Array, layerName: string): MvtLayer | null {
  const r = new Reader(data);
  while (r.pos < r.end) {
    const tag = r.varint();
    if (tag >> 3 !== 3 || (tag & 7) !== 2) { r.skip(tag & 7); continue; }
    const lr = r.sub();
    let name = '';
    let extent = 4096;
    const keys: string[] = [];
    const values: (string | number | boolean)[] = [];
    const feats: Array<{ tags: number[]; type: number; geom: number[] }> = [];
    while (lr.pos < lr.end) {
      const t = lr.varint();
      const field = t >> 3, wire = t & 7;
      if (field === 1) name = lr.string();
      else if (field === 2) {
        const fr = lr.sub();
        const f = { tags: [] as number[], type: 0, geom: [] as number[] };
        while (fr.pos < fr.end) {
          const ft = fr.varint();
          const ff = ft >> 3;
          if (ff === 2) f.tags = fr.packed();
          else if (ff === 3) f.type = fr.varint();
          else if (ff === 4) f.geom = fr.packed();
          else fr.skip(ft & 7);
        }
        feats.push(f);
      } else if (field === 3) keys.push(lr.string());
      else if (field === 4) values.push(readValue(lr.sub()));
      else if (field === 5) extent = lr.varint();
      else lr.skip(wire);
    }
    if (name !== layerName) continue;
    const polygons: MvtPolygon[] = [];
    for (const f of feats) {
      if (f.type !== 3) continue;
      const props: MvtPolygon['props'] = {};
      for (let k = 0; k + 1 < f.tags.length; k += 2) props[keys[f.tags[k]!]!] = values[f.tags[k + 1]!]!;
      polygons.push({ rings: decodeRings(f.geom), props });
    }
    return { name, extent, polygons };
  }
  return null;
}
