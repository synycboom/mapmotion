/**
 * Corner map (picture in picture): the map sits in a rounded box in one
 * corner of the frame and the rest is a solid key colour, so in CapCut the
 * travel clip fills the screen and the map rides in the corner.
 *
 * The map is rendered at the box's own size, not shrunk from a full frame,
 * so its labels stay readable and the camera frames each stop for the box.
 */

export type Corner = 'tl' | 'tr' | 'bl' | 'br';
export const CORNERS: readonly Corner[] = ['tl', 'tr', 'bl', 'br'];

export interface Inset {
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
  border: number;
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

export function cornerInset(frameW: number, frameH: number, corner: Corner): Inset {
  let w: number;
  let h: number;
  if (frameW > frameH) {
    // Landscape: a 16:9 box a bit over a third of the width.
    w = even(frameW * 0.4);
    h = even((w * 9) / 16);
  } else {
    // Vertical and square: a square box, big enough to read on a phone.
    w = even(frameW * (frameH > frameW ? 0.6 : 0.46));
    h = w;
  }
  const m = Math.round(Math.min(frameW, frameH) * 0.045);
  return {
    x: corner === 'tl' || corner === 'bl' ? m : frameW - m - w,
    y: corner === 'tl' || corner === 'tr' ? m : frameH - m - h,
    w,
    h,
    radius: Math.round(w * 0.06),
    border: Math.max(2, Math.round(Math.min(frameW, frameH) * 0.006)),
  };
}

export function isCorner(v: string | null | undefined): v is Corner {
  return v === 'tl' || v === 'tr' || v === 'bl' || v === 'br';
}
