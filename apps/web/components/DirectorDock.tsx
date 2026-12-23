'use client';

import { memo, useEffect, useState } from 'react';
import { SAMPLE_TRIPS } from '../lib/directorSample';
import type { DirectorProposal } from '../lib/director';

/**
 * The AI Director's chat.
 *
 * The chat itself is drawn by the open agentic web runtime
 * (public/editor/runtime), booted by public/editor/site.js. React draws the
 * empty mount once and never touches it again: the markup below is static,
 * so React has nothing to reconcile inside it, and `memo` with no props keeps
 * that part from re-rendering at all. The proposal cards above it are
 * ordinary React and change as the Director proposes.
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
 * Example requests. With a real model, a tap puts one in the Director's
 * message box, ready to send or edit. In the sample run, a tap sends it, since
 * the scripted model plays only these. Every place in them is in the editor's
 * own place index, so they work offline from the geocoder too.
 */
const EXAMPLES = SAMPLE_TRIPS.map((t) => t.request);

function fillExample(text: string, send: boolean) {
  const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>('#ns-input');
  if (!input) return;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const sendButton = document.querySelector<HTMLButtonElement>('#ns-send');
  if (send && sendButton && !sendButton.disabled) sendButton.click();
  else input.focus();
}

/**
 * Whether the Director runs the sample: the runtime's "In use" line says it
 * uses the mock router, which the manifest makes the site's scripted model
 * when the site has no AI key. A visitor who saves their own key leaves it.
 */
function inSample(): boolean {
  return /mock/i.test(document.querySelector('#ns-in-use')?.textContent ?? '');
}

function useSampleMode(): boolean {
  const [sample, setSample] = useState(false);
  useEffect(() => {
    const update = () => setSample(inSample());
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, []);
  return sample;
}

/** The runtime's mount. Static and memoised so React never redraws it. */
const RuntimeMount = memo(function RuntimeMount() {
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
  return <div dangerouslySetInnerHTML={{ __html: MOUNT_HTML }} />;
});

export interface DirectorDockProps {
  proposals: DirectorProposal[];
  reviewChanges: boolean;
  onReviewChange: (on: boolean) => void;
  onApply: (id: string) => void;
  onApplyAll: () => void;
  onDiscard: (id: string) => void;
}

const KIND_LABEL: Record<string, string> = {
  trip: 'Trip',
  look: 'Look and camera',
  titles: 'Titles',
};

function DirectorDockInner({
  proposals,
  reviewChanges,
  onReviewChange,
  onApply,
  onApplyAll,
  onDiscard,
}: DirectorDockProps) {
  const sample = useSampleMode();
  return (
    <section
      id="assistant"
      className="director-dock"
      aria-labelledby="director-heading"
      data-testid="director-dock"
      data-sample={sample ? 'true' : 'false'}
    >
      <h2 id="director-heading" className="director-heading">
        <span aria-hidden="true">🎬</span> AI Director
      </h2>
      <label className="director-review">
        <input
          type="checkbox"
          checked={reviewChanges}
          onChange={(e) => onReviewChange(e.target.checked)}
          data-testid="director-review"
        />
        Ask before the Director changes the project
      </label>
      {proposals.length > 0 && (
        <div className="director-proposals" role="region" aria-label="Changes waiting for you" data-testid="director-proposals">
          <p className="director-proposals-head">
            {proposals.length === 1 ? 'The Director suggests a change' : `The Director suggests ${proposals.length} changes`}
          </p>
          {proposals.map((p) => (
            <div key={p.id} className="director-proposal" data-testid="director-proposal" data-kind={p.change.kind}>
              <strong>{KIND_LABEL[p.change.kind] ?? p.change.kind}</strong>
              <ul>
                {p.lines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <div className="director-proposal-actions">
                <button type="button" className="director-apply" onClick={() => onApply(p.id)}>
                  Apply
                </button>
                <button type="button" onClick={() => onDiscard(p.id)}>
                  Discard
                </button>
              </div>
            </div>
          ))}
          {proposals.length > 1 && (
            <button type="button" className="director-apply director-apply-all" onClick={onApplyAll}>
              Apply all {proposals.length}
            </button>
          )}
        </div>
      )}
      {sample && (
        <p className="director-sample" data-testid="director-sample">
          <strong>Sample run, no AI key needed.</strong> Nothing goes to an AI provider: a scripted stand-in plays the
          AI model, so it runs only the three example trips below, using the real agents and editor tools. Add your own key in ⚙ AI model settings
          to ask for anything.
        </p>
      )}
      <div className="director-examples" aria-label={sample ? 'Sample runs' : 'Example requests'}>
        <span>{sample ? 'Run a sample:' : 'Try:'}</span>
        {EXAMPLES.map((text) => (
          <button
            key={text}
            type="button"
            onClick={() => fillExample(text, inSample())}
            title={sample ? 'Send this to the Director' : 'Put this in the message box'}
          >
            {sample ? '▶ ' : ''}
            {text}
          </button>
        ))}
      </div>
      <RuntimeMount />
    </section>
  );
}

export const DirectorDock = memo(DirectorDockInner);
