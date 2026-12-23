/**
 * The AI Director's sample run: a scripted stand-in for the AI model, so a
 * visitor (or a judge) can watch the whole agent network work with no AI key.
 *
 * The browser runs the real network and the editor's real site actions, as
 * with any model. Only the model's turns are scripted: this module reads the
 * conversation an agent sends and answers with the next step of a fixed plan,
 * in the OpenAI chat-completions shape. Place coordinates come from the
 * editor's own place search, not from the script, so the run is grounded the
 * same way a real one is.
 *
 * It is served at /api/director-sample/v1 and named in the manifest as the
 * default router, marked `mock`, whenever the site has no AI key of its own.
 * A visitor who adds their own key moves to the real model.
 */

/** Where the sample router answers, under the site's origin. */
export const SAMPLE_ROUTER_PATH = '/api/director-sample/v1';

/** The model name the sample's replies carry, so the trace shows a sample. */
export const SAMPLE_MODEL = 'mapmotion-sample-script';

export interface SampleTrip {
  id: string;
  /** The request a visitor sends to run this sample; the Director's examples. */
  request: string;
  /** Words that pick this sample out of a message, all lowercase. */
  keywords: string[];
  places: string[];
  legModes: string[];
  look: Record<string, unknown>;
  titles: { title: string; subtitle: string };
  /** Why this look, as the look designer says it. */
  lookWhy: string;
}

export const SAMPLE_TRIPS: SampleTrip[] = [
  {
    id: 'japan',
    request: 'Two weeks in Japan by train: Tokyo, Kyoto, Osaka and Hiroshima, vertical for Reels',
    keywords: ['japan', 'kyoto', 'hiroshima'],
    places: ['Tokyo', 'Kyoto', 'Osaka', 'Hiroshima'],
    legModes: ['train', 'train', 'train'],
    look: { format: '9x16', styleId: 'positron', orbit: 15, speed: 0.9 },
    titles: { title: 'Japan by train', subtitle: 'Two weeks, four cities' },
    lookWhy: 'Vertical 9:16 for Reels, a clean light map, and a slow turn at each stop.',
  },
  {
    id: 'california',
    request: 'A road trip down the California coast: San Francisco, Santa Barbara and Los Angeles',
    keywords: ['california', 'santa barbara', 'los angeles', 'road trip'],
    places: ['San Francisco', 'Santa Barbara', 'Los Angeles'],
    legModes: ['car', 'car'],
    look: { styleId: 'bright', bearingMode: 'travel', orbit: 10 },
    titles: { title: 'California coast', subtitle: 'San Francisco to Los Angeles' },
    lookWhy: 'A colourful map, and the camera turns so the road always heads up.',
  },
  {
    id: 'europe',
    request: 'Flights from Bangkok to London, then Paris and Rome by train, on the paper map',
    keywords: ['bangkok', 'london', 'paris', 'rome'],
    places: ['Bangkok', 'London', 'Paris', 'Rome'],
    legModes: ['air', 'train', 'train'],
    look: { styleId: 'paper', globe: true },
    titles: { title: 'Bangkok to Rome', subtitle: 'London, Paris and Rome' },
    lookWhy: 'The paper map you asked for, on a globe because the trip crosses continents.',
  },
];

/** The chat-completions request fields the sample reads. */
export interface ChatRequest {
  messages?: Array<{
    role?: string;
    content?: unknown;
    name?: string;
    tool_calls?: Array<{ function?: { name?: string; arguments?: string } }>;
  }>;
  tools?: Array<{ function?: { name?: string } }>;
}

/** One scripted reply: a tool call or a final answer. */
export type SampleStep = { tool: string; arguments: Record<string, unknown> } | { text: string };

interface Turn {
  /** The last user message's text. */
  request: string;
  /** Tool results since that message, oldest first, by tool name. */
  results: Array<{ name: string; content: string }>;
  /** Tool names called since that message, oldest first. */
  called: string[];
  offered: Set<string>;
}

function text(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((p) => (p && typeof p === 'object' && 'text' in p ? String((p as { text: unknown }).text) : '')).join(' ');
  }
  return '';
}

function readTurn(body: ChatRequest): Turn {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  let start = 0;
  messages.forEach((m, i) => {
    if (m?.role === 'user') start = i;
  });
  const turn: Turn = {
    request: text(messages[start]?.content),
    results: [],
    called: [],
    offered: new Set((body.tools ?? []).map((t) => t?.function?.name ?? '').filter(Boolean)),
  };
  for (const m of messages.slice(start + 1)) {
    if (m?.role === 'assistant') {
      for (const tc of m.tool_calls ?? []) if (tc?.function?.name) turn.called.push(tc.function.name);
    } else if (m?.role === 'tool') {
      turn.results.push({ name: m.name ?? '', content: text(m.content) });
    }
  }
  return turn;
}

/** The sample a message asks for, or null. */
export function findSample(message: string): SampleTrip | null {
  const t = message.toLowerCase();
  let best: SampleTrip | null = null;
  let bestHits = 0;
  for (const s of SAMPLE_TRIPS) {
    const hits = s.keywords.filter((k) => t.includes(k)).length;
    if (hits > bestHits) {
      best = s;
      bestHits = hits;
    }
  }
  return best;
}

/**
 * A tool result as an object. The runtime wraps a site action's answer as
 * {action, status, result} and an agent's as {text}; this unwraps both.
 */
function parse(content: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(content);
    if (!v || typeof v !== 'object') return null;
    const o = v as Record<string, unknown>;
    if (o.result && typeof o.result === 'object' && 'status' in o) return o.result as Record<string, unknown>;
    return o;
  } catch {
    return null;
  }
}

const NOT_A_SAMPLE =
  'This is the sample run, with a scripted stand-in for the AI model, so it can only play the three example trips. ' +
  'Press one of the examples above to watch the Director plan it. To ask for anything else, add your own AI key in ⚙ AI model settings below.';

function proposedAnywhere(results: Turn['results']): boolean {
  return results.some((r) => /proposed["\s:]*true|waits? for the visitor to press apply|waiting for apply/i.test(r.content));
}

function directorStep(turn: Turn): SampleStep {
  const t = turn.request.toLowerCase();
  const done = (name: string) => turn.called.includes(name);
  // Short follow-ups the sample understands without a trip.
  if (/\bundo\b/.test(t) && turn.offered.has('website_undo_director_change')) {
    if (!done('website_undo_director_change')) return { tool: 'website_undo_director_change', arguments: {} };
    const r = parse(turn.results.at(-1)?.content ?? '');
    return { text: r?.ok === false ? `Nothing to undo: ${String(r.reason ?? 'no Director change yet')}.` : 'Done, the project is back as it was before my last change.' };
  }
  if (/\b(play|watch|preview)\b/.test(t) && !findSample(t) && turn.offered.has('website_play_preview')) {
    if (!done('website_play_preview')) return { tool: 'website_play_preview', arguments: {} };
    return { text: 'Playing the preview from the start.' };
  }
  const sample = findSample(t);
  if (!sample) return { text: NOT_A_SAMPLE };
  const onEditor = turn.offered.has('website_get_project');
  if (onEditor && !done('website_get_project')) return { tool: 'website_get_project', arguments: {} };
  if (!done('trip_planner')) {
    return {
      tool: 'trip_planner',
      arguments: {
        request: `${sample.places.join(', ')}, in that order, travelling by ${[...new Set(sample.legModes)].join(' and ')}.`,
      },
    };
  }
  if (onEditor && !done('look_designer')) {
    return {
      tool: 'look_designer',
      arguments: { request: `New trip: ${sample.request}. Name: ${sample.titles.title}.` },
    };
  }
  if (!onEditor) {
    const link = turn.results.map((r) => r.content.match(/https?:\/\/\S+/)?.[0]).find(Boolean);
    return { text: link ? `Here is your trip in the MapMotion editor: ${link}` : 'I could not make the editor link.' };
  }
  const stops = sample.places.join(', ');
  if (proposedAnywhere(turn.results)) {
    return {
      text:
        `Sample run: I planned ${stops} with a title card and a matching look. ` +
        'Nothing has changed yet: the changes are waiting in this panel. Press Apply all, then Play to watch it.',
    };
  }
  return { text: `Sample run: ${stops} is on the map with a title card and a matching look. Press Play to watch it.` };
}

function plannerStep(turn: Turn, sample: SampleTrip): SampleStep {
  const searches = turn.results.filter((r) => r.name === 'website_search_places');
  if (searches.length < sample.places.length && turn.offered.has('website_search_places')) {
    return { tool: 'website_search_places', arguments: { query: sample.places[searches.length], limit: 3 } };
  }
  // Take each place's best match from the editor's own search.
  const stops: Array<{ name: string; lng: number; lat: number }> = [];
  const legModes: string[] = [];
  const missing: string[] = [];
  sample.places.forEach((place, i) => {
    const hit = (parse(searches[i]?.content ?? '')?.results as Array<Record<string, unknown>> | undefined)?.[0];
    if (hit && typeof hit.lng === 'number' && typeof hit.lat === 'number') {
      if (stops.length) legModes.push(sample.legModes[i - 1] ?? 'air');
      stops.push({ name: String(hit.name ?? place).slice(0, 60), lng: hit.lng, lat: hit.lat });
    } else {
      missing.push(place);
    }
  });
  const writer = turn.offered.has('website_set_trip') ? 'website_set_trip' : 'website_build_editor_link';
  if (!turn.called.includes(writer)) {
    if (stops.length < 2) return { text: `I could not find enough of the places (${missing.join(', ')}) to make a trip.` };
    return { tool: writer, arguments: { stops, legModes } };
  }
  const result = parse(turn.results.at(-1)?.content ?? '') ?? {};
  const route = stops.map((s, i) => (i ? `${legModes[i - 1]} to ${s.name}` : s.name)).join(', ');
  const left = missing.length ? ` Left out, not found: ${missing.join(', ')}.` : '';
  if (result.ok === false) return { text: `The editor refused the trip: ${String(result.reason ?? 'no reason given')}.` };
  if (writer === 'website_build_editor_link') return { text: `Stops: ${route}.${left} Link: ${String(result.link ?? result.url ?? '')}` };
  if (result.proposed === true) return { text: `Proposed, not applied yet: ${route}. It waits for the visitor to press Apply.${left}` };
  return { text: `On the map: ${route}.${left}` };
}

function designerStep(turn: Turn, sample: SampleTrip): SampleStep {
  const done = (name: string) => turn.called.includes(name);
  if (!done('website_get_project') && turn.offered.has('website_get_project')) return { tool: 'website_get_project', arguments: {} };
  // Keep only settings the editor offers, as its project says.
  const project = parse(turn.results.find((r) => r.name === 'website_get_project')?.content ?? '') ?? {};
  const options = (project.options ?? {}) as Record<string, Array<{ id: string } | string>>;
  const ids = (k: string) => (options[k] ?? []).map((o) => (typeof o === 'string' ? o : o.id));
  const look = { ...sample.look };
  if (ids('styles').length && typeof look.styleId === 'string' && !ids('styles').includes(look.styleId)) delete look.styleId;
  if (!done('website_set_look')) return { tool: 'website_set_look', arguments: look };
  if (!done('website_set_titles')) return { tool: 'website_set_titles', arguments: sample.titles };
  const waiting = proposedAnywhere(turn.results);
  return {
    text: `${waiting ? 'Proposed, waiting for Apply' : 'Changed'}: ${sample.lookWhy} Title "${sample.titles.title}".`,
  };
}

/** The next scripted step for the agent that sent this request. */
export function sampleStep(body: ChatRequest): SampleStep {
  const turn = readTurn(body);
  const offered = turn.offered;
  if (offered.has('trip_planner') || offered.has('look_designer')) return directorStep(turn);
  const sample = findSample(turn.request) ?? SAMPLE_TRIPS[0];
  if (offered.has('website_set_look') || offered.has('website_set_titles')) return designerStep(turn, sample);
  if (offered.has('website_search_places') || offered.has('website_set_trip') || offered.has('website_build_editor_link')) {
    return plannerStep(turn, sample);
  }
  return { text: NOT_A_SAMPLE };
}

/** The step as a chat-completions stream (server-sent events). */
export function sampleStream(step: SampleStep, seq: number): string {
  const base = { id: `sample-${seq}`, object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: SAMPLE_MODEL };
  const chunks: unknown[] = [];
  if ('tool' in step) {
    chunks.push({
      ...base,
      choices: [
        {
          index: 0,
          delta: {
            role: 'assistant',
            tool_calls: [
              { index: 0, id: `call_${seq}`, type: 'function', function: { name: step.tool, arguments: JSON.stringify(step.arguments) } },
            ],
          },
          finish_reason: null,
        },
      ],
    });
    chunks.push({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] });
  } else {
    chunks.push({ ...base, choices: [{ index: 0, delta: { role: 'assistant', content: step.text }, finish_reason: null }] });
    chunks.push({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
  }
  return chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n';
}
