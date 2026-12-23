import {
  HourlyBudget,
  MAX_REQUEST_BYTES,
  inferenceConfig,
  publicOrigin,
  shapeChatBody,
} from '../../../../../../lib/directorInference';

/**
 * The AI Director's site-paid router: OpenAI-style chat/completions,
 * forwarded to the configured provider with the site's key. Off (404) unless
 * DIRECTOR_LLM_API_KEY is set. See lib/directorInference.ts for its limits.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const perVisitor = new Map<number, HourlyBudget>();
const perInstance = new Map<number, HourlyBudget>();
const budgetFor = (map: Map<number, HourlyBudget>, limit: number) => {
  let b = map.get(limit);
  if (!b) map.set(limit, (b = new HourlyBudget(limit)));
  return b;
};

function refuse(status: number, message: string, origin: string | null) {
  return Response.json(
    { error: { message, type: 'director_proxy' } },
    { status, headers: origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {} },
  );
}

/** Only this site's own pages may use the site's key. */
function sameSite(req: Request): string | null {
  const origin = req.headers.get('origin');
  const self = publicOrigin(req);
  return origin === self ? origin : null;
}

export async function POST(req: Request) {
  const cfg = inferenceConfig();
  if (!cfg) return new Response('Not found', { status: 404 });
  const origin = sameSite(req);
  if (!origin) return refuse(403, 'This router serves the MapMotion editor only.', null);

  const visitor =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown';
  if (!budgetFor(perInstance, cfg.perInstancePerHour).take('all')) {
    return refuse(429, 'The free Director is busy this hour. Add your own AI key in AI model settings to keep going.', origin);
  }
  if (!budgetFor(perVisitor, cfg.perVisitorPerHour).take(visitor)) {
    return refuse(429, 'You have used this hour’s free Director requests. Add your own AI key in AI model settings to keep going.', origin);
  }

  const text = await req.text();
  if (text.length > MAX_REQUEST_BYTES) return refuse(413, 'This request is too large.', origin);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return refuse(400, 'The request is not JSON.', origin);
  }
  const body = shapeChatBody(parsed, cfg);
  if (!body) return refuse(400, 'The request has no messages.', origin);

  // The browser's own Authorization header, if any, is never forwarded.
  let upstream: Response;
  try {
    upstream = await fetch(`${cfg.upstream}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify(body),
    });
  } catch {
    return refuse(502, 'The AI provider could not be reached. Try again in a moment.', origin);
  }
  const headers: Record<string, string> = {
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
    'Cache-Control': 'no-store',
    'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
  };
  return new Response(upstream.body, { status: upstream.status, headers });
}

export function OPTIONS(req: Request) {
  const origin = sameSite(req);
  return new Response(null, {
    status: origin ? 204 : 403,
    headers: origin
      ? {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          Vary: 'Origin',
        }
      : {},
  });
}
