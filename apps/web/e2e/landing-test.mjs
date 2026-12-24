// The landing page at `/`, and the redirect that keeps old editor links alive.
//
// The editor used to live at `/` and carries the whole project in the query
// string, so every link anyone ever shared is `/?s=…`. The most important
// thing to prove here is that those links still open the editor with the
// query untouched, and that a bare `/` is the landing page.
//
// The HTTP checks need nothing but the built app. The browser checks
// (layout on a phone, clicking through to the editor) run when a Playwright
// chromium is installed, and are reported as skipped otherwise.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const APP_PORT = 3270;
const BASE = `http://localhost:${APP_PORT}`;
const exe = [
  process.env.CHROME_PATH,
  '/opt/pw-browsers/chromium/chrome-linux/chrome',
  '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
].find((p) => p && existsSync(p));

const checks = {};
const pass = (k) => { checks[k] = true; console.log(`  ✓ ${k}`); };
const fail = (k, d) => { checks[k] = false; console.log(`  ✗ ${k}${d ? `: ${d}` : ''}`); };
const expect = (ok, k, d) => (ok ? pass(k) : fail(k, d));

const killTree = (child) => {
  // See mobile-test.mjs: `npx next start` forks a grandchild that must die too.
  try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} }
};
const app = spawn('npx', ['next', 'start', '-p', String(APP_PORT)], {
  cwd: new URL('..', import.meta.url).pathname,
  stdio: 'ignore',
  detached: true,
});
process.on('exit', () => killTree(app));
let up = false;
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(`${BASE}/editor`)).ok) { up = true; break; } } catch {}
  await sleep(500);
}
if (!up) {
  console.log('❌ app did not start (run `npm run build` first)');
  process.exit(1);
}

console.log('\n[landing] HTTP');
{
  const res = await fetch(`${BASE}/`, { redirect: 'manual' });
  const html = await res.text();
  expect(res.status === 200, 'bare / is served directly (200)', `got ${res.status}`);
  expect(html.includes('data-testid="landing"'), '/ is the landing page');
  expect(/<h1[^>]*>[^<]*map video/i.test(html), 'landing has its headline');
  for (const id of ['cta-header', 'cta-hero', 'cta-band']) {
    const m = html.match(new RegExp(`<a[^>]*href="([^"]*)"[^>]*data-testid="${id}"|<a[^>]*data-testid="${id}"[^>]*href="([^"]*)"`));
    const href = m && (m[1] ?? m[2]);
    expect(href === '/editor', `${id} links to the editor`, `href=${href}`);
  }
  const slots = html.match(/data-demo-slot="/g)?.length ?? 0;
  expect(slots >= 4, `demo video slots are present (${slots})`);
  const videos = [...html.matchAll(/<video[^>]*src="([^"]+)"[^>]*poster="([^"]+)"/g)];
  expect(videos.length === slots, `every demo slot has a real video (${videos.length}/${slots})`);
  for (const [, src, poster] of videos) {
    const v = await fetch(`${BASE}${src}`);
    const bytes = (await v.arrayBuffer()).byteLength;
    expect(v.ok && /video\/mp4/.test(v.headers.get('content-type') ?? '') && bytes < 1_200_000, `${src} is served as MP4 under 1.2 MB (${Math.round(bytes / 1024)} KB)`);
    const pr = await fetch(`${BASE}${poster}`);
    expect(pr.ok && /image\//.test(pr.headers.get('content-type') ?? ''), `${poster} poster is served`);
  }
  expect(!/class="[^"]*placeholder/.test(html), 'no placeholder play buttons');
  expect(!/maplibre/i.test(html), 'landing does not load MapLibre');
}

const OLD_LINKS = [
  '/?s=Paris,2.3522,48.8566~Lyon,4.8357,45.7640&spd=2.5',
  '/?autotest=1&res=0.5',
  '/?s=Bangkok,100.5018,13.7563~Chiang%20Mai,98.9853,18.7883&l=d&style=minimal',
];
for (const link of OLD_LINKS) {
  const res = await fetch(`${BASE}${link}`, { redirect: 'manual' });
  const loc = res.headers.get('location') ?? '';
  const target = new URL(loc, BASE);
  const want = new URL(link, BASE);
  // Compare decoded parameters: Next may percent-encode `,` and `~` on the
  // way through, which changes the text of the URL but not its meaning.
  const same = [...want.searchParams].every(([k, v]) => target.searchParams.get(k) === v)
    && [...target.searchParams].length === [...want.searchParams].length;
  expect(
    res.status === 307 && target.pathname === '/editor' && same,
    `old link ${link.slice(0, 32)}… → /editor with the same query`,
    `${res.status} ${loc}`,
  );
}
{
  const res = await fetch(`${BASE}/editor?s=Paris,2.3522,48.8566~Lyon,4.8357,45.7640`, { redirect: 'manual' });
  expect(res.status === 200, '/editor with a query is served directly', `got ${res.status}`);
}

if (!exe) {
  console.log('\n[landing] browser checks skipped: no Playwright chromium found');
} else {
  const { chromium, devices } = await import('playwright-core');
  const browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox'],
  });

  for (const [name, opts] of [
    ['iphone', { ...devices['iPhone 13'] }],
    ['desktop', { viewport: { width: 1440, height: 900 } }],
  ]) {
    console.log(`\n[landing] ${name}`);
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}/`, { waitUntil: 'load' });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow <= 0, `no sideways scroll (${overflow}px)`);
    expect(await page.locator('[data-testid="cta-hero"]').isVisible(), 'hero button visible');
    // Every demo actually plays: scroll each into view (the grid's videos
    // only fetch their metadata until then) and watch the clock move.
    const plays = [];
    for (const slot of await page.locator('[data-demo-slot] video').all()) {
      await slot.scrollIntoViewIfNeeded();
      await page.waitForTimeout(1200);
      plays.push(
        await slot.evaluate(async (v) => {
          const t0 = v.currentTime;
          await new Promise((r) => setTimeout(r, 800));
          return { id: v.closest('[data-demo-slot]').dataset.demoSlot, moved: v.currentTime > t0, w: v.videoWidth, h: v.videoHeight, paused: v.paused };
        }),
      );
    }
    for (const p of plays) expect(p.moved && !p.paused && p.w > 0, `${p.id} video plays (${p.w}x${p.h})`);
    expect(errors.length === 0, 'no page errors', errors.join('; '));
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `/tmp/landing-${name}.png`, fullPage: true });
    await ctx.close();
  }

  console.log('\n[landing] click through');
  const page = await browser.newPage();
  await page.goto(`${BASE}/`, { waitUntil: 'load' });
  await page.click('[data-testid="cta-hero"]');
  await page.waitForURL(/\/editor/, { timeout: 15_000 }).catch(() => {});
  expect(new URL(page.url()).pathname === '/editor', 'hero button opens the editor', page.url());

  await page.goto(`${BASE}${OLD_LINKS[0]}`, { waitUntil: 'load' });
  const u = new URL(page.url());
  expect(
    u.pathname === '/editor' && u.searchParams.get('s')?.startsWith('Paris,2.3522'),
    'an old shared link opens its project in the editor',
    page.url(),
  );
  await browser.close();
}

console.log('\n=== RESULT ===');
const total = Object.keys(checks).length;
const good = Object.values(checks).filter(Boolean).length;
console.log(`${good}/${total} checks passed`);
const ok = good === total;
console.log(ok ? '\n✅ Landing page and old editor links work' : '\n❌ Failures');
process.exit(ok ? 0 : 1);
