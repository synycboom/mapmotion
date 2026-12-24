import type { Metadata } from 'next';
import Link from 'next/link';
import s from './landing.module.css';

/**
 * The marketing page at `/`.
 *
 * The editor lives at `/editor`; `middleware.ts` forwards any `/` request
 * that carries a query there, so links shared before the move still open
 * the project they describe.
 *
 * This page is a server component with no client JavaScript of its own, so
 * it renders as static HTML and doesn't pull in MapLibre or the exporter.
 *
 * Every claim on it should be true of the editor as shipped. When a feature
 * changes, change the copy here with it.
 */

export const metadata: Metadata = {
  title: 'Mapmotion — turn any trip into an animated map video',
  description:
    'Add your stops, pick a map style and export an animated map video as MP4, WebM or GIF, right in your browser. Free, unlimited exports, no account.',
  openGraph: {
    title: 'Mapmotion — animated map videos in your browser',
    description:
      'Flights, road trips and rail journeys as animated map videos. Free, unlimited exports, no account.',
    type: 'website',
  },
};

const EDITOR = '/editor';

/**
 * Demo videos, each a real MapMotion export of the matching template
 * (public/demos, made with scripts/render-demos.md). A slot without `src`
 * shows a placeholder, so a new demo can be listed before its video exists.
 */
interface Demo {
  id: string;
  title: string;
  caption: string;
  aspect: '16x9' | '9x16' | '1x1';
  src?: string;
  poster?: string;
}

const HERO_DEMO: Demo = {
  id: 'hero',
  title: 'World tour',
  caption: 'Flights from London to Sydney, on a globe',
  aspect: '16x9',
  src: '/demos/hero.mp4',
  poster: '/demos/hero.jpg',
};

const DEMOS: Demo[] = [
  {
    id: 'road-trip',
    title: 'Road trip',
    caption: 'A car follows real roads from stop to stop',
    aspect: '16x9',
    src: '/demos/road-trip.mp4',
    poster: '/demos/road-trip.jpg',
  },
  {
    id: 'vertical-short',
    title: 'Vertical short',
    caption: '9:16 for TikTok, Reels and Shorts',
    aspect: '9x16',
    src: '/demos/vertical-short.mp4',
    poster: '/demos/vertical-short.jpg',
  },
  {
    id: 'rail',
    title: 'Europe by rail',
    caption: 'Train legs between five capitals, with a title card',
    aspect: '16x9',
    src: '/demos/rail.mp4',
    poster: '/demos/rail.jpg',
  },
];

const STEPS = [
  {
    n: '1',
    title: 'Add your stops',
    body: 'Search for places, or import a GPX or KML track, or drop in photos and Mapmotion places them from their location data.',
  },
  {
    n: '2',
    title: 'Make it yours',
    body: 'Choose how you travel between stops, a map style, pins and camera moves. The preview plays exactly what you will export.',
  },
  {
    n: '3',
    title: 'Export',
    body: 'Download an MP4, WebM or GIF in 16:9, 9:16 or 1:1. It renders on your own device, so there is no queue.',
  },
];

const FEATURES: { title: string; body: string; wide?: boolean }[] = [
  {
    title: 'AI Director',
    body: 'Describe your trip in plain words, like “six days in the Dolomites, driving from Bolzano”, and the AI Director finds the places, picks how you travel, sets the style, camera and title card, and plays the preview. Everything it does stays editable. It runs in your browser with the AI provider you choose, and other agent websites can call it too.',
    wide: true,
  },
  {
    title: 'Eight ways to travel',
    body: 'Flight, car, motorbike, train, ferry, bike, walk or a straight line. A vehicle rides along the route, and car, motorbike, bike and walking legs follow real roads and paths.',
  },
  {
    title: 'Map styles',
    body: 'Five built-in styles or your own style URL, with globe view, 3D terrain and switches for each kind of label.',
  },
  {
    title: 'Region highlighting',
    body: 'Fill any country, or a group like the EU, Schengen Area, ASEAN, the Nordics, G7 or BRICS, each in its own colour.',
  },
  {
    title: 'Notes on the map',
    body: 'Text, images, arrows, lines, boxes and circles pinned to real places. They move with the map and fade in and out when you choose.',
  },
  {
    title: 'Soundtrack, cut to the beat',
    body: 'Add a music track, see its waveform, and snap the animation to the beat in one click.',
  },
  {
    title: 'Title cards',
    body: 'A title and subtitle that open the video, with an optional closing card, so it is ready to post as it is.',
  },
  {
    title: 'Pins your way',
    body: 'Seven pin styles, including emoji and your own image as the marker.',
  },
  {
    title: 'Start from a template',
    body: 'World tour, road trip, Europe by rail or a vertical short. Pick one, then change anything.',
  },
  {
    title: 'Saved and shareable',
    body: 'Projects save in your browser, and the link in your address bar always opens the exact video you were making.',
  },
];

const FAQ = [
  {
    q: 'Is it really free?',
    a: 'Yes. Exports are unlimited and cost nothing, because the video renders on your own computer rather than on our servers. Each export carries a small Mapmotion mark in the corner.',
  },
  {
    q: 'Do I need an account?',
    a: 'No. Open the editor and start. Your projects are saved in this browser, and you can share any project as a link.',
  },
  {
    q: 'What formats can I export?',
    a: 'MP4 or WebM video, depending on what your browser can encode, and animated GIF. Frames come in 16:9 landscape, 9:16 vertical and 1:1 square.',
  },
  {
    q: 'Where does the map come from?',
    a: 'OpenStreetMap data, served by OpenFreeMap. The credit is shown on the map and included in every export.',
  },
  {
    q: 'What do you collect?',
    a: 'Only anonymous usage counts, such as how many stops a video has or which format you picked. Place names, coordinates, titles and searches are never sent.',
  },
];

function DemoSlot({ demo, priority = false }: { demo: Demo; priority?: boolean }) {
  const ratio = demo.aspect === '9x16' ? s.r916 : demo.aspect === '1x1' ? s.r11 : s.r169;
  return (
    <figure className={s.demo} data-demo-slot={demo.id}>
      <div className={`${s.frame} ${ratio}`}>
        {demo.src ? (
          <video
            className={s.video}
            src={demo.src}
            poster={demo.poster}
            autoPlay
            muted
            loop
            playsInline
            preload={priority ? 'auto' : 'metadata'}
            aria-label={`${demo.title}: ${demo.caption}`}
          />
        ) : (
          <div className={s.placeholder} aria-label={`${demo.title} demo video`}>
            <svg className={s.route} viewBox="0 0 160 90" aria-hidden="true">
              <path d="M18 70 Q 50 10 82 44 T 142 22" />
              <circle cx="18" cy="70" r="3.5" />
              <circle cx="82" cy="44" r="3.5" />
              <circle cx="142" cy="22" r="3.5" />
            </svg>
            <span className={s.play} aria-hidden="true" />
          </div>
        )}
      </div>
      <figcaption className={s.caption}>
        <strong>{demo.title}</strong>
        <span>{demo.caption}</span>
      </figcaption>
    </figure>
  );
}

export default function LandingPage() {
  return (
    <div className={s.page} data-testid="landing">
      <header className={s.header}>
        <Link href="/" className={s.brand} aria-label="Mapmotion home">
          <span className={s.logo} aria-hidden="true" />
          Mapmotion
        </Link>
        <nav className={s.nav} aria-label="Main">
          <a href="#examples">Examples</a>
          <a href="#features">Features</a>
          <a href="#faq">FAQ</a>
          <Link href={EDITOR} className={s.navCta} data-testid="cta-header">
            Open the editor
          </Link>
        </nav>
      </header>

      <main>
        <section className={s.hero}>
          <div className={s.heroText}>
            <p className={s.kicker}>Animated map videos, made in your browser</p>
            <h1 className={s.h1}>Turn any trip into a map video worth watching.</h1>
            <p className={s.lede}>
              Add your stops, pick a style and export a cinematic fly-through as MP4, WebM or GIF.
              Free and unlimited, with no account and nothing to install.
            </p>
            <div className={s.ctaRow}>
              <Link href={EDITOR} className={s.cta} data-testid="cta-hero">
                Start making a video
              </Link>
              <a href="#examples" className={s.ghost}>
                See examples
              </a>
            </div>
            <ul className={s.proof}>
              <li>Unlimited free exports</li>
              <li>16:9, 9:16 and 1:1</li>
              <li>GPX, KML and photo import</li>
              <li>AI Director</li>
            </ul>
          </div>
          <div className={s.heroMedia}>
            <DemoSlot demo={HERO_DEMO} priority />
          </div>
        </section>

        <section id="examples" className={s.section} aria-labelledby="examples-h">
          <h2 id="examples-h" className={s.h2}>
            Made with Mapmotion
          </h2>
          <p className={s.sub}>Intros for travel vlogs, route recaps and short vertical clips.</p>
          <div className={s.demoGrid}>
            {DEMOS.map((d) => (
              <DemoSlot key={d.id} demo={d} />
            ))}
          </div>
        </section>

        <section className={s.section} aria-labelledby="how-h">
          <h2 id="how-h" className={s.h2}>
            From idea to video in three steps
          </h2>
          <ol className={s.steps}>
            {STEPS.map((step) => (
              <li key={step.n} className={s.step}>
                <span className={s.stepN} aria-hidden="true">
                  {step.n}
                </span>
                <h3 className={s.h3}>{step.title}</h3>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="features" className={s.section} aria-labelledby="features-h">
          <h2 id="features-h" className={s.h2}>
            Everything a map segment needs
          </h2>
          <p className={s.sub}>Built for travel creators, history channels and anyone with a route to show.</p>
          <ul className={s.features}>
            {FEATURES.map((f) => (
              <li key={f.title} className={f.wide ? `${s.feature} ${s.featureWide}` : s.feature}>
                <h3 className={s.h3}>{f.title}</h3>
                <p>{f.body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className={`${s.section} ${s.band}`} aria-labelledby="free-h">
          <h2 id="free-h" className={s.h2}>
            Export as often as you like
          </h2>
          <p className={s.bandText}>
            Mapmotion renders every frame on your own device, so there are no export credits, no monthly cap and
            no render queue. Make ten versions and keep the best one.
          </p>
          <Link href={EDITOR} className={s.cta} data-testid="cta-band">
            Open the editor
          </Link>
        </section>

        <section id="faq" className={s.section} aria-labelledby="faq-h">
          <h2 id="faq-h" className={s.h2}>
            Questions
          </h2>
          <div className={s.faq}>
            {FAQ.map((item) => (
              <details key={item.q} className={s.qa}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className={s.footer}>
        <span>© Mapmotion</span>
        <span>Map data © OpenStreetMap contributors · © OpenFreeMap</span>
        <Link href={EDITOR}>Editor</Link>
      </footer>
    </div>
  );
}
