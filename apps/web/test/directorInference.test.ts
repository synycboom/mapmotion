import { describe, expect, it } from 'vitest';
import { HourlyBudget, inferenceConfig, shapeChatBody } from '../lib/directorInference';
import { GET } from '../app/editor/agent-manifest.json/route';
import manifest from '../agent/agent-manifest.json';

const cfg = inferenceConfig({ DIRECTOR_LLM_API_KEY: 'test-key', DIRECTOR_LLM_MAX_TOKENS: '1000' })!;

describe('inferenceConfig', () => {
  it('is off without a key', () => {
    expect(inferenceConfig({})).toBeNull();
    expect(inferenceConfig({ DIRECTOR_LLM_API_KEY: '  ' })).toBeNull();
  });
  it('defaults to hosted Otari and the network model', () => {
    expect(cfg.upstream).toBe('https://api.otari.ai/api/v1');
    expect(cfg.model).toBe('alibaba/qwen3.8-flash');
    expect(cfg.maxTokens).toBe(1000);
  });
});

describe('shapeChatBody', () => {
  it('forces the model and caps the answer length', () => {
    const out = shapeChatBody(
      { model: 'some/expensive-model', messages: [{ role: 'user', content: 'hi' }], max_tokens: 99999, stream: true, tools: [] },
      cfg,
    );
    expect(out).toEqual({
      model: 'alibaba/qwen3.8-flash',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
      max_tokens: 1000,
      tools: [],
    });
  });
  it('drops fields it does not know, such as provider-run tools', () => {
    const out = shapeChatBody({ messages: [{ role: 'user', content: 'x' }], web_search_options: {}, background: true }, cfg)!;
    expect(Object.keys(out).sort()).toEqual(['max_tokens', 'messages', 'model', 'stream']);
  });
  it('refuses a body with no messages', () => {
    expect(shapeChatBody({ messages: [] }, cfg)).toBeNull();
    expect(shapeChatBody('nope', cfg)).toBeNull();
  });
});

describe('HourlyBudget', () => {
  it('allows the limit, refuses one more, and resets next hour', () => {
    const b = new HourlyBudget(2);
    expect(b.take('a', 0)).toBe(true);
    expect(b.take('a', 1)).toBe(true);
    expect(b.take('a', 2)).toBe(false);
    expect(b.take('b', 2)).toBe(true);
    expect(b.take('a', 3_600_001)).toBe(true);
  });
});

describe('the manifest route', () => {
  it('points the default router at the sample script, marked mock, when the site has no key', async () => {
    delete process.env.DIRECTOR_LLM_API_KEY;
    const res = GET(new Request('https://mapmotion.example/editor/agent-manifest.json'));
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const body = await res.json();
    expect(body.llm_router).toEqual({
      base_url: 'https://mapmotion.example/api/director-sample/v1',
      mock: true,
      byok_router: manifest.llm_router.byok_router,
    });
    expect({ ...body, llm_router: manifest.llm_router }).toEqual(manifest);
  });
  it('points the default router at the site proxy when the site has a key', async () => {
    process.env.DIRECTOR_LLM_API_KEY = 'test-key';
    try {
      const res = GET(new Request('https://mapmotion.example/editor/agent-manifest.json'));
      const body = await res.json();
      expect(body.llm_router).toEqual({
        base_url: 'https://mapmotion.example/api/director-llm/v1',
        publisher_funded: true,
        mock: false,
        byok_router: 'https://api.otari.ai/api/v1',
      });
      // The key itself never appears in the manifest.
      expect(JSON.stringify(body)).not.toContain('test-key');
    } finally {
      delete process.env.DIRECTOR_LLM_API_KEY;
    }
  });
});
