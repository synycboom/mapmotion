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
<p class="director-lede">Describe a trip and the Director builds the fly-through: the stops, how you travel between them, the map style, the camera and the title card. You can change anything it does by hand.</p>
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
      <div dangerouslySetInnerHTML={{ __html: MOUNT_HTML }} />
    </section>
  );
}

export const DirectorDock = memo(DirectorDockInner);
