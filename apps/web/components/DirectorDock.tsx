'use client';

import { memo, useEffect } from 'react';

/**
 * The AI Director's chat.
 *
 * The chat itself is drawn by the open agentic web runtime
 * (public/editor/runtime), booted by public/editor/site.js. React draws the
 * empty mount once and never touches it again: the markup below is static,
 * so React has nothing to reconcile inside it, and `memo` with no props keeps
 * the component from re-rendering at all.
 *
 * Keep the ids. site.js uses #assistant-status and #agent-app, and the
 * runtime fills the data-ns-slot elements.
 */
const MOUNT_HTML = `
<p class="director-note">Your messages and this project's settings go to the AI provider you choose in the settings below. You confirm before a video is rendered.</p>
<p id="assistant-status" role="status">Connecting the Director… If this message stays, the Director could not load. The editor still works without it.</p>
<div id="agent-app">
  <div data-ns-slot="header"></div>
  <div data-ns-slot="chat"></div>
  <div data-ns-slot="settings"></div>
  <div data-ns-slot="agents"></div>
</div>`;

/** Where the Director's files live; see public/editor/agent-manifest.json. */
const SITE_SCRIPT = '/editor/site.js';

/**
 * Example requests. A tap puts one in the Director's message box, ready to
 * send or edit; it sends nothing by itself. Every place in them is in the
 * editor's own place index, so they work offline from the geocoder too.
 */
const EXAMPLES = [
  'Two weeks in Japan by train: Tokyo, Kyoto, Osaka and Hiroshima, vertical for Reels',
  'A road trip down the California coast from San Francisco to Los Angeles',
  'Flights from Bangkok to London, then Paris and Rome by train, on the paper map',
];

function fillExample(text: string) {
  const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>('#ns-input');
  if (!input) return;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
}

function DirectorDockInner() {
  useEffect(() => {
    // Load once per page. A module script runs once even if this effect
    // re-runs (React may mount twice in development), but the tag is
    // checked anyway so the network panel stays tidy.
    if (document.querySelector(`script[src="${SITE_SCRIPT}"]`)) return;
    const s = document.createElement('script');
    s.type = 'module';
    s.src = SITE_SCRIPT;
    document.body.appendChild(s);
  }, []);

  return (
    <section
      id="assistant"
      className="director-dock"
      aria-labelledby="director-heading"
      data-testid="director-dock"
    >
      <h2 id="director-heading" className="director-heading">
        <span aria-hidden="true">🎬</span> AI Director
      </h2>
      <div className="director-examples" aria-label="Example requests">
        <span>Try:</span>
        {EXAMPLES.map((text) => (
          <button key={text} type="button" onClick={() => fillExample(text)} title="Put this in the message box">
            {text}
          </button>
        ))}
      </div>
      <div dangerouslySetInnerHTML={{ __html: MOUNT_HTML }} />
    </section>
  );
}

export const DirectorDock = memo(DirectorDockInner);
