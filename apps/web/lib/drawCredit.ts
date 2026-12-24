/**
 * The map's credit, drawn the same way in the preview and in every export.
 *
 * - corner: a small line along the bottom of the map's own box (the whole
 *   frame, or the corner card), shrunk to fit on one line.
 * - end: nothing until the last seconds, then a centred line on the closing
 *   frames, the way film credits do it.
 * - off: nothing; the person credits the data in their video's description.
 */
export type CreditMode = 'corner' | 'end' | 'off';
export const CREDIT_MODES: CreditMode[] = ['corner', 'end', 'off'];
export const isCreditMode = (v: unknown): v is CreditMode => CREDIT_MODES.includes(v as CreditMode);

/** How long the closing credit stays up. */
export const END_CREDIT_MS = 2500;

/** The words to paste into a description when the credit is left out. */
export const CREDIT_FOR_DESCRIPTION = 'Map data © OpenStreetMap contributors. Map style © OpenFreeMap.';

export interface CreditBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * A shorter credit for a small card: OpenStreetMap's guidelines accept
 * "© OpenStreetMap" where space is tight.
 */
export function compactCredit(text: string): string {
  return text.replace(/ contributors/g, '').replace(/\s*·\s*/g, ' ');
}

export function drawCredit(
  ctx: CanvasRenderingContext2D,
  text: string | undefined,
  opts: {
    mode: CreditMode;
    /** The whole frame. */
    width: number;
    height: number;
    /** The map's box; the whole frame when absent. */
    box?: CreditBox | null;
    tMs?: number;
    durationMs?: number;
  },
): void {
  if (!text || opts.mode === 'off') return;
  const { width, height } = opts;
  ctx.save();
  ctx.textBaseline = 'bottom';
  if (opts.mode === 'end') {
    const from = Math.max(0, (opts.durationMs ?? 0) - END_CREDIT_MS);
    const t = opts.tMs ?? 0;
    if (t < from) {
      ctx.restore();
      return;
    }
    const a = Math.min(1, (t - from) / 400);
    const size = fit(ctx, text, Math.max(12, Math.round(width / 64)), width * 0.9, 600);
    ctx.textAlign = 'center';
    paint(ctx, text, width / 2, height - Math.round(height * 0.06), a, size);
    ctx.restore();
    return;
  }
  const box = opts.box ?? { x: 0, y: 0, w: width, h: height };
  const card = box.w < width * 0.9;
  const words = card ? compactCredit(text) : text;
  const pad = Math.max(3, Math.round(box.w * 0.012));
  const want = card ? Math.max(7, Math.round(box.w / 60)) : Math.max(11, Math.round(width / 160));
  const size = fit(ctx, words, want, box.w - pad * 2, 400);
  ctx.textAlign = 'left';
  paint(ctx, words, box.x + pad, box.y + box.h - pad, 1, size);
  ctx.restore();
}

/** The largest size, up to `want`, at which the text fits on one line. */
function fit(ctx: CanvasRenderingContext2D, text: string, want: number, maxW: number, weight: number): number {
  let size = want;
  for (;;) {
    ctx.font = `${weight} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    if (size <= 5 || ctx.measureText(text).width <= maxW) return size;
    size -= 1;
  }
}

function paint(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, alpha: number, size: number) {
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, size * 0.25);
  ctx.strokeStyle = `rgba(0,0,0,${0.45 * alpha})`;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = `rgba(255,255,255,${0.88 * alpha})`;
  ctx.fillText(text, x, y);
}
