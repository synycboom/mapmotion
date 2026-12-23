import { describe, expect, it } from 'vitest';
import { findSample, sampleStep, sampleStream, type ChatRequest } from '../lib/directorSample';

const tools = (...names: string[]) => names.map((name) => ({ type: 'function', function: { name } }));
const DIRECTOR = tools('trip_planner', 'look_designer', 'website_get_project', 'website_play_preview', 'website_undo_director_change');
const PLANNER = tools('website_search_places', 'website_get_project', 'website_set_trip', 'website_build_editor_link');
const DESIGNER = tools('website_get_project', 'website_set_look', 'website_set_titles');

/** Play an agent's turn against the script, answering each tool call. */
function run(agentTools: ReturnType<typeof tools>, request: string, answer: (name: string, args: Record<string, unknown>) => unknown) {
  const messages: NonNullable<ChatRequest['messages']> = [
    { role: 'system', content: 'instructions' },
    { role: 'user', content: request },
  ];
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  for (let i = 0; i < 20; i++) {
    const step = sampleStep({ messages, tools: agentTools });
    if ('text' in step) return { calls, text: step.text };
    calls.push({ name: step.tool, args: step.arguments });
    messages.push({ role: 'assistant', content: null, tool_calls: [{ function: { name: step.tool, arguments: JSON.stringify(step.arguments) } }] });
    // Wrap answers the way the runtime does: site actions in {status, result}, agents in {text}.
    const out = answer(step.tool, step.arguments);
    const content =
      typeof out === 'string'
        ? JSON.stringify({ cruse: 1, text: out })
        : JSON.stringify({ action: `x#${step.tool}`, status: 'succeeded', result: out });
    messages.push({ role: 'tool', name: step.tool, content });
  }
  throw new Error('the script never answered');
}

const PLACES: Record<string, [number, number]> = { Tokyo: [139.69, 35.69], Kyoto: [135.75, 35.02], Osaka: [135.5, 34.69], Hiroshima: [132.45, 34.4] };

describe('the sample script', () => {
  it('picks the sample a message asks for', () => {
    expect(findSample('Two weeks in Japan by train')?.id).toBe('japan');
    expect(findSample('A road trip down the California coast')?.id).toBe('california');
    expect(findSample('Bangkok to London')?.id).toBe('europe');
    expect(findSample('Iceland ring road')).toBeNull();
  });

  it('runs the director: project, planner, designer, then says the changes wait for Apply', () => {
    const r = run(DIRECTOR, 'Two weeks in Japan by train: Tokyo, Kyoto, Osaka and Hiroshima', (name) =>
      name === 'website_get_project' ? { ok: true } : 'Proposed, not applied yet. It waits for the visitor to press Apply.',
    );
    expect(r.calls.map((c) => c.name)).toEqual(['website_get_project', 'trip_planner', 'look_designer']);
    expect(r.text).toMatch(/Apply all/);
    expect(r.text).not.toMatch(/is on the map/);
  });

  it('plans with the coordinates the place search returns', () => {
    const r = run(PLANNER, 'Tokyo, Kyoto, Osaka, Hiroshima, in that order, travelling by train.', (name, args) => {
      if (name === 'website_search_places') {
        const p = PLACES[String(args.query)];
        return { ok: true, results: [{ name: args.query, lng: p[0], lat: p[1] }] };
      }
      return { ok: true, proposed: true };
    });
    expect(r.calls.filter((c) => c.name === 'website_search_places')).toHaveLength(4);
    const set = r.calls.find((c) => c.name === 'website_set_trip')!.args as { stops: Array<{ lng: number }>; legModes: string[] };
    expect(set.stops.map((s) => s.lng)).toEqual([139.69, 135.75, 135.5, 132.45]);
    expect(set.legModes).toEqual(['train', 'train', 'train']);
    expect(r.text).toMatch(/^Proposed, not applied yet/);
  });

  it('leaves out a place the search cannot find', () => {
    const r = run(PLANNER, 'Tokyo, Kyoto, Osaka, Hiroshima', (name, args) =>
      name === 'website_search_places'
        ? { ok: true, results: args.query === 'Osaka' ? [] : [{ name: args.query, ...{ lng: PLACES[String(args.query)][0], lat: PLACES[String(args.query)][1] } }] }
        : { ok: true },
    );
    const set = r.calls.find((c) => c.name === 'website_set_trip')!.args as { stops: Array<{ name: string }>; legModes: string[] };
    expect(set.stops.map((s) => s.name)).toEqual(['Tokyo', 'Kyoto', 'Hiroshima']);
    expect(set.legModes).toHaveLength(2);
    expect(r.text).toMatch(/not found: Osaka/);
  });

  it('designs the look from the options the editor offers', () => {
    const r = run(DESIGNER, 'New trip: Two weeks in Japan by train. Name: Japan by train.', (name) =>
      name === 'website_get_project' ? { ok: true, options: { styles: [{ id: 'liberty' }, { id: 'paper' }] } } : { ok: true, applied: true },
    );
    expect(r.calls.map((c) => c.name)).toEqual(['website_get_project', 'website_set_look', 'website_set_titles']);
    // positron is not offered here, so it is left out.
    expect(r.calls[1].args.styleId).toBeUndefined();
    expect(r.calls[1].args.format).toBe('9x16');
    expect(r.text).toMatch(/^Changed/);
  });

  it('explains itself for a request it cannot play', () => {
    const r = run(DIRECTOR, 'Iceland ring road please', () => ({}));
    expect(r.calls).toEqual([]);
    expect(r.text).toMatch(/sample run/);
  });

  it('streams a tool call and an answer the way chat completions do', () => {
    const tool = sampleStream({ tool: 'website_get_project', arguments: {} }, 1);
    expect(tool).toMatch(/"finish_reason":"tool_calls"/);
    expect(tool.trim().endsWith('data: [DONE]')).toBe(true);
    const answer = sampleStream({ text: 'Hi' }, 2);
    expect(JSON.parse(answer.split('\n\n')[0].slice(6)).choices[0].delta.content).toBe('Hi');
  });
});
