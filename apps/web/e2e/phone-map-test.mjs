import { chromium } from 'playwright-core';
const BASE = process.env.BASE ?? 'https://mapmotion-web.vercel.app';
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1' });
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => logs.push(`${m.type()} ${m.text()}`.slice(0, 200)));
page.on('pageerror', (e) => logs.push('pageerror ' + e.message));
await page.goto(`${BASE}/editor`);
await page.waitForFunction(() => window.__map && window.__map.isStyleLoaded(), null, { timeout: 90000 });
await page.waitForTimeout(4000);
const stat = async (label) => {
  const s = await page.evaluate(() => {
    const m = window.__map, c = m.getCanvas();
    const r = c.getBoundingClientRect();
    const gl = m.painter?.context?.gl;
    const px = new Uint8Array(4);
    let center = null;
    if (gl) { gl.readPixels(Math.floor(gl.drawingBufferWidth / 2), Math.floor(gl.drawingBufferHeight / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); center = Array.from(px); }
    const vis = m.getStyle().layers.filter((l) => (m.getLayoutProperty(l.id, 'visibility') ?? 'visible') === 'visible').length;
    return { canvas: [c.width, c.height], css: [Math.round(r.width), Math.round(r.height), Math.round(r.x), Math.round(r.y)], buffer: gl && [gl.drawingBufferWidth, gl.drawingBufferHeight], lost: gl?.isContextLost(), center, visibleLayers: vis, totalLayers: m.getStyle().layers.length, dpr: devicePixelRatio, maxTex: gl?.getParameter(gl.MAX_TEXTURE_SIZE), maxRb: gl?.getParameter(gl.MAX_RENDERBUFFER_SIZE), webgl2: typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext };
  });
  console.log(label, JSON.stringify(s));
  const ok = !s.lost && s.css[0] > 100 && s.css[1] > 50 && s.center && s.center[3] === 255 && (s.center[0] + s.center[1] + s.center[2]) > 120;
  console.log(ok ? '✓' : '✗', label, 'map is on the page and drawing');
  globalThis.fails = (globalThis.fails ?? 0) + (ok ? 0 : 1);
};
await stat('idle');
await page.screenshot({ path: '/tmp/mm-idle.png' });
await page.getByRole('button', { name: 'Play' }).first().click();
await page.waitForTimeout(1500);
await stat('playing');
await page.screenshot({ path: '/tmp/mm-playing.png' });
await page.setViewportSize({ width: 1200, height: 800 }); await page.waitForTimeout(2000);
await stat('turned to wide');
await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(2000);
await stat('back to phone');
console.log(`${globalThis.fails ? 'FAILED ' + globalThis.fails : 'all passed'}`);
console.log(logs.filter((l) => !/posthog|ERR_TUNNEL/.test(l)).slice(0, 15).join('\n'));
await browser.close();
