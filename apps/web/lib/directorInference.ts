/**
 * Optional site-paid inference for the AI Director (spec §4, "Default
 * inference"), so judges and first-time visitors can try it without an AI
 * key of their own.
 *
 * It is OFF unless the deployment sets DIRECTOR_LLM_API_KEY. With no key,
 * the manifest stays exactly as published in agent/agent-manifest.json and
 * every visitor brings their own key. With a key, the manifest points the
 * default router at /api/director-llm/v1 on this site, marked
 * publisher_funded, and the proxy there adds the key on the server. A
 * visitor who adds their own key still goes to byok_router instead; their
 * key never reaches this proxy.
 *
 * The key costs whoever owns it money, so the proxy keeps its own limits on
 * top of the provider's spending cap (set one there too):
 *   - only POST chat/completions, only from this site's own pages;
 *   - only the model below, with a capped answer length;
 *   - a request-size cap, and a per-visitor and per-instance hourly budget.
 * The budgets live in memory, so each serverless instance counts on its own:
 * they slow abuse down rather than stop it. The provider-side cap is the
 * real limit.
 */

export interface DirectorInferenceConfig {
  apiKey: string;
  upstream: string;
  model: string;
  maxTokens: number;
  perVisitorPerHour: number;
  perInstancePerHour: number;
}

export function inferenceConfig(env: Record<string, string | undefined> = process.env): DirectorInferenceConfig | null {
  const apiKey = env.DIRECTOR_LLM_API_KEY?.trim();
  if (!apiKey) return null;
  const num = (v: string | undefined, d: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : d;
  };
  return {
    apiKey,
    upstream: (env.DIRECTOR_LLM_BASE_URL?.trim() || 'https://api.otari.ai/api/v1').replace(/\/$/, ''),
    model: env.DIRECTOR_LLM_MODEL?.trim() || 'alibaba/qwen3.8-flash',
    maxTokens: num(env.DIRECTOR_LLM_MAX_TOKENS, 2048),
    perVisitorPerHour: num(env.DIRECTOR_LLM_VISITOR_HOURLY, 60),
    perInstancePerHour: num(env.DIRECTOR_LLM_HOURLY, 600),
  };
}

/** The path, under the site origin, of the site-paid router. */
export const DIRECTOR_ROUTER_PATH = '/api/director-llm/v1';

/** Fixed-window counters, in memory. */
export class HourlyBudget {
  private counts = new Map<string, { windowStart: number; n: number }>();
  constructor(private readonly limit: number, private readonly windowMs = 3_600_000) {}

  /** Count one request for `key`; false when the budget for this hour is spent. */
  take(key: string, now = Date.now()): boolean {
    const entry = this.counts.get(key);
    if (!entry || now - entry.windowStart >= this.windowMs) {
      this.counts.set(key, { windowStart: now, n: 1 });
      if (this.counts.size > 5000) this.prune(now);
      return true;
    }
    if (entry.n >= this.limit) return false;
    entry.n += 1;
    return true;
  }

  private prune(now: number) {
    for (const [k, v] of this.counts) if (now - v.windowStart >= this.windowMs) this.counts.delete(k);
  }
}

export const MAX_REQUEST_BYTES = 300_000;

/**
 * Rewrite a chat/completions body for the upstream: the configured model and
 * a capped answer length, whatever the page asked for. Returns null for a
 * body that is not a chat request.
 */
export function shapeChatBody(raw: unknown, cfg: DirectorInferenceConfig): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const body = raw as Record<string, unknown>;
  if (!Array.isArray(body.messages) || body.messages.length === 0) return null;
  const out: Record<string, unknown> = {
    model: cfg.model,
    messages: body.messages,
    stream: body.stream === true,
    max_tokens: Math.min(
      typeof body.max_tokens === 'number' && body.max_tokens > 0 ? body.max_tokens : cfg.maxTokens,
      cfg.maxTokens,
    ),
  };
  for (const k of ['tools', 'tool_choice', 'temperature', 'top_p', 'stream_options', 'parallel_tool_calls']) {
    if (body[k] !== undefined) out[k] = body[k];
  }
  return out;
}

/**
 * This site's own origin as the browser sees it: from the forwarded host
 * header the platform sets, falling back to the request URL.
 */
export function publicOrigin(req: Request): string {
  const url = new URL(req.url);
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  const proto = req.headers.get('x-forwarded-proto') ?? url.protocol.replace(/:$/, '');
  return host ? `${proto}://${host.split(',')[0]!.trim()}` : url.origin;
}
