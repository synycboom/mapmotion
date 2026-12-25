/**
 * Soft clouds drifting across the frame. Positions come from a fixed seed
 * and the frame time only, so the preview and every export frame agree.
 */
function rand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
    return (s & 0xffffff) / 0x1000000;
  };
}

interface Cloud {
  x: number;
  y: number;
  scale: number;
  speed: number;
  puffs: { dx: number; dy: number; r: number }[];
}

const CLOUDS: Cloud[] = (() => {
  const r = rand(20261225);
  return Array.from({ length: 8 }, () => ({
    x: r(),
    y: 0.08 + r() * 0.84,
    scale: 0.6 + r() * 0.8,
    speed: 0.004 + r() * 0.006,
    puffs: Array.from({ length: 6 }, () => ({ dx: (r() - 0.5) * 1.6, dy: (r() - 0.5) * 0.45, r: 0.35 + r() * 0.4 })),
  }));
})();

export function drawClouds(ctx: CanvasRenderingContext2D, tMs: number, width: number, height: number): void {
  const unit = Math.min(width, height);
  ctx.save();
  for (const c of CLOUDS) {
    const size = unit * 0.14 * c.scale;
    const span = width + size * 4;
    const x = ((((c.x * span + (tMs / 1000) * c.speed * width) % span) + span) % span) - size * 2;
    const y = c.y * height;
    // Shadow first, offset down-right, then the cloud itself.
    for (const pass of [0, 1]) {
      for (const p of c.puffs) {
        const px = x + p.dx * size + (pass === 0 ? size * 0.35 : 0);
        const py = y + p.dy * size + (pass === 0 ? size * 0.5 : 0);
        const rr = p.r * size;
        const g = ctx.createRadialGradient(px, py, 0, px, py, rr);
        if (pass === 0) {
          g.addColorStop(0, 'rgba(20,30,45,0.16)');
          g.addColorStop(1, 'rgba(20,30,45,0)');
        } else {
          g.addColorStop(0, 'rgba(255,255,255,0.75)');
          g.addColorStop(0.6, 'rgba(255,255,255,0.45)');
          g.addColorStop(1, 'rgba(255,255,255,0)');
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, rr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}
