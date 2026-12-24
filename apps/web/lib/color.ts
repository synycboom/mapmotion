/**
 * Colours with opacity.
 *
 * Every colour the editor stores is a hex string: `#rrggbb` when it is fully
 * opaque and `#rrggbbaa` when it isn't. That one form works everywhere the
 * colour ends up — MapLibre paint properties, the 2D canvas the titles and
 * pins are drawn on, SVG, and CSS — so nothing downstream has to convert it,
 * and older projects (plain `#rrggbb`) keep working unchanged.
 */

export interface Rgba {
  r: number; // 0–255
  g: number;
  b: number;
  a: number; // 0–1
}

export interface Hsva {
  h: number; // 0–360
  s: number; // 0–1
  v: number; // 0–1
  a: number; // 0–1
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Parse `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()` or `rgba()`. */
export function parseColor(input: string | undefined | null): Rgba | null {
  if (!input) return null;
  const s = input.trim().toLowerCase();
  let m = /^#?([0-9a-f]{3,8})$/.exec(s);
  if (m) {
    let h = m[1]!;
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(s);
  if (m) {
    const alpha = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return {
      r: clamp(Math.round(+m[1]!), 0, 255),
      g: clamp(Math.round(+m[2]!), 0, 255),
      b: clamp(Math.round(+m[3]!), 0, 255),
      a: clamp(alpha, 0, 1),
    };
  }
  return null;
}

const hex2 = (n: number) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0');

/** `#rrggbb`, or `#rrggbbaa` when not fully opaque. */
export function formatColor(c: Rgba): string {
  const base = `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
  const a = Math.round(clamp(c.a, 0, 1) * 255);
  return a >= 255 ? base : base + hex2(a);
}

/** Tidy any accepted colour string into the stored form, or `fallback`. */
export function normalizeColor(input: string | undefined | null, fallback: string): string {
  const c = parseColor(input);
  return c ? formatColor(c) : fallback;
}

/** The colour without its alpha, as `#rrggbb`. */
export function opaqueHex(input: string): string {
  const c = parseColor(input) ?? { r: 0, g: 0, b: 0, a: 1 };
  return formatColor({ ...c, a: 1 });
}

/**
 * Alpha in 0–1 (1 when the string has none or can't be read), to the
 * nearest percent: hex alpha has 255 steps, so 50% comes back as 0.502.
 */
export function alphaOf(input: string | undefined | null): number {
  return Math.round((parseColor(input)?.a ?? 1) * 100) / 100;
}

/** The same colour at a new alpha. */
export function withAlpha(input: string, a: number): string {
  const c = parseColor(input) ?? { r: 0, g: 0, b: 0, a: 1 };
  return formatColor({ ...c, a });
}

export function rgbaToHsva({ r, g, b, a }: Rgba): Hsva {
  const R = r / 255;
  const G = g / 255;
  const B = b / 255;
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === R) h = ((G - B) / d) % 6;
    else if (max === G) h = (B - R) / d + 2;
    else h = (R - G) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max, a };
}

export function hsvaToRgba({ h, s, v, a }: Hsva): Rgba {
  const c = v * s;
  const hh = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const [r1, g1, b1] =
    hh < 1 ? [c, x, 0] : hh < 2 ? [x, c, 0] : hh < 3 ? [0, c, x] : hh < 4 ? [0, x, c] : hh < 5 ? [x, 0, c] : [c, 0, x];
  const m = v - c;
  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
    a,
  };
}
