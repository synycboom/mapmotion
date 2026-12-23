import type { MutableRefObject } from 'react';
import type { CheckedLook, CheckedTitles, TravelMode, TripStop } from '@mapmotion/engine';

/**
 * The editor's side of the AI Director.
 *
 * The Director is an agent network (see public/editor/agent-manifest.json)
 * that runs in the visitor's browser through the open agentic web runtime.
 * Its site actions (public/editor/site-actions.js) do nothing on their own:
 * each one calls a method of this object, which the editor page installs on
 * `window.__mapmotion`. The methods run the same state setters as the
 * editor's own controls, so the Director and the visitor share one set of
 * rules, and whatever the Director does shows up in the panels and can be
 * changed by hand afterwards.
 *
 * Every method checks its input first and returns `{ ok: false, reason }`
 * without changing anything when it refuses. Methods throw only on an
 * unexpected failure, which the runtime reports as "unknown outcome".
 */

export const DIRECTOR_API_VERSION = 1;

export interface DirectorRefusal {
  ok: false;
  reason: string;
  field?: string;
}

export interface PlaceResult {
  name: string;
  detail: string;
  lng: number;
  lat: number;
}

export interface DirectorApi {
  version: number;
  /** The whole project as plain JSON, plus the options the other methods accept. */
  getState(): Record<string, unknown>;
  /** Look up places by name through the editor's own place search. */
  searchPlaces(query: string, limit?: number): Promise<{ ok: true; results: PlaceResult[] } | DirectorRefusal>;
  /** Replace the trip: stops in order and how each leg is travelled. */
  setTrip(input: unknown): Record<string, unknown> | DirectorRefusal;
  /** Change the map style, frame, pacing or camera. Only the fields given change. */
  setLook(input: unknown): Record<string, unknown> | DirectorRefusal;
  /** Change the title card text or the outro. */
  setTitles(input: unknown): Record<string, unknown> | DirectorRefusal;
  /** Round every leg and pause to whole beats of the loaded soundtrack. */
  snapToBeat(): Record<string, unknown> | DirectorRefusal;
  /** Play the preview from the start. */
  playPreview(): Record<string, unknown> | DirectorRefusal;
  /** Put back the project as it was before the Director's last change. */
  undo(): Record<string, unknown> | DirectorRefusal;
  /**
   * The read-only check behind exportVideo: what would be rendered, or the
   * reason it can't be. The confirmation dialog shows this before anything runs.
   */
  checkExport(input: unknown): Record<string, unknown> | DirectorRefusal;
  /** Start rendering the video in the browser. The visitor confirms first. */
  exportVideo(input: unknown): Promise<Record<string, unknown> | DirectorRefusal>;
}

/**
 * Install the API on `window.__mapmotion`. Each call goes to the latest
 * handlers in `ref`, which the editor replaces on every render, so the
 * Director always reads and writes the current state.
 *
 * Returns a function that removes it again.
 */
export function installDirectorApi(ref: MutableRefObject<DirectorApi | null>): () => void {
  const call =
    <K extends keyof DirectorApi>(key: K) =>
    (...args: unknown[]) => {
      const api = ref.current;
      if (!api) {
        return { ok: false, reason: 'The editor is still starting. Try again in a moment.' };
      }
      return (api[key] as (...a: unknown[]) => unknown)(...args);
    };
  const facade = {
    version: DIRECTOR_API_VERSION,
    getState: call('getState'),
    searchPlaces: call('searchPlaces'),
    setTrip: call('setTrip'),
    setLook: call('setLook'),
    setTitles: call('setTitles'),
    snapToBeat: call('snapToBeat'),
    playPreview: call('playPreview'),
    undo: call('undo'),
    checkExport: call('checkExport'),
    exportVideo: call('exportVideo'),
  };
  const w = window as unknown as { __mapmotion?: unknown };
  w.__mapmotion = facade;
  window.dispatchEvent(new Event('mapmotion:ready'));
  return () => {
    if (w.__mapmotion === facade) delete w.__mapmotion;
  };
}

/** Plain-object check for inputs that arrive from the agent runtime. */
export function asRecord(input: unknown): Record<string, unknown> {
  return input && typeof input === 'object' && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};
}

// ---- proposals ----
// With review on, a Director change waits as a proposal until the visitor
// presses Apply in the Director panel.


export type DirectorChange =
  | { kind: 'trip'; trip: { stops: TripStop[]; legModes: TravelMode[] } }
  | { kind: 'look'; look: CheckedLook['patch'] }
  | { kind: 'titles'; titles: CheckedTitles['patch'] };

export interface DirectorProposal {
  id: string;
  change: DirectorChange;
  /** What the visitor reads: one line per thing that would change. */
  lines: string[];
}

const MODE_WORDS: Record<string, string> = {
  air: 'fly',
  car: 'drive',
  moto: 'ride',
  train: 'train',
  sea: 'ferry',
  bike: 'cycle',
  walk: 'walk',
  direct: 'straight line',
  file: 'track',
};

const FORMAT_WORDS: Record<string, string> = {
  '16x9': '16:9 landscape',
  '9x16': '9:16 vertical',
  '1x1': '1:1 square',
};

/** Plain-language lines for a proposal card. */
export function describeChange(change: DirectorChange, styleLabel: (id: string) => string = (id) => id): string[] {
  if (change.kind === 'trip') {
    const { stops, legModes } = change.trip;
    const route = stops
      .map((s, i) => (i === 0 ? s.name : `${MODE_WORDS[legModes[i - 1] ?? 'air'] ?? 'fly'} to ${s.name}`))
      .join(', ');
    return [`New trip with ${stops.length} stops: ${route}`, 'Replaces the stops on the map now.'];
  }
  if (change.kind === 'look') {
    const p = change.look;
    const lines: string[] = [];
    if (p.styleId) lines.push(`Map style: ${styleLabel(p.styleId)}`);
    if (p.format) lines.push(`Frame: ${FORMAT_WORDS[p.format] ?? p.format}`);
    if (p.speed !== undefined) lines.push(`Speed: ${p.speed}×`);
    if (p.zoomPreset) lines.push(`Framing: ${p.zoomPreset}`);
    if (p.bearingMode) lines.push(p.bearingMode === 'travel' ? 'Camera turns to follow the route' : 'Camera keeps north up');
    if (p.orbit !== undefined) lines.push(p.orbit === 0 ? 'No turn at each stop' : `Turns ${Math.abs(p.orbit)}° at each stop`);
    if (p.arc !== undefined) lines.push(`Camera height between stops: ${p.arc}`);
    if (p.globe !== undefined) lines.push(p.globe ? 'Globe view' : 'Flat map');
    if (p.pitch !== undefined) lines.push(`Tilt: ${p.pitch}°`);
    return lines;
  }
  const p = change.titles;
  const lines: string[] = [];
  if (p.title !== undefined) lines.push(p.title ? `Title: “${p.title}”` : 'Remove the title');
  if (p.subtitle !== undefined) lines.push(p.subtitle ? `Subtitle: “${p.subtitle}”` : 'Remove the subtitle');
  if (p.outro !== undefined) lines.push(p.outro ? 'Add a closing card' : 'No closing card');
  return lines;
}
